# Score & Drop

A weekly log of learning cinematic bass music in FL Studio: journal pages for each of the 24 weeks, demos with every version, and the references used along the way. Built on the Score & Drop design system.

- **Node 20+**, one dependency (`better-sqlite3`), no framework.
- **SQLite** database and uploaded audio live in `data/` (set `DATA_DIR` to move it).
- **Caddy** in front for HTTPS, compression, and serving audio and static files.
- **One account**, created from the server's terminal. There is no sign-up page.

## Run it locally

```sh
npm install
npm run set-password      # create the account
npm run dev               # http://127.0.0.1:3000, restarts on code changes
npm test                  # auth rules, cookies, lockout, uploads
```

The public pages are open to everyone. Log in at `/login` (or open any `/edit` page) to edit weeks, upload demos, and change the references, the introduction and the month titles.

## The account

```sh
npm run set-password
```

Prompts for a name and a password (at least 10 characters; typing is hidden). Running it again changes them and **logs out every device**. You log in with the name (any letter case) and the password.

Non-interactive, for scripts and provisioning, with the password on standard input so it stays out of your shell history and the process list:

```sh
printf '%s\n' "$PASSWORD" | npm run set-password -- --name "Thomas Dargent"
```

`SD_NAME` and `SD_PASSWORD` environment variables also work. Leave out `--name` to keep the current one.

## How login works

- Passwords are stored as **scrypt** hashes (N=2¹⁵, r=8, p=1, 16-byte salt).
- A session is a random 256-bit token. Only its SHA-256 hash is stored, so a copy of the database cannot be used to log in.
- The token travels in an `HttpOnly`, `SameSite=Lax` cookie valid **180 days**. `Secure` is added when the request arrives over HTTPS, either directly or through a proxy that sends `X-Forwarded-Proto: https`.
- **5 wrong tries from one address lock logins from it for 5 minutes**, even with the right password. Wrong tries are forgotten after 15 quiet minutes. The counter lives in memory, so restarting the server clears it.
- Behind a proxy, set `TRUST_PROXY=1` so the lockout uses the client's address from `X-Forwarded-For` instead of the proxy's. Leave it unset when the app faces the internet directly, otherwise anyone could choose their own address with that header.
- Every change goes through the JSON API, which requires the session cookie, an `X-SD-Request` header and a same-site `Origin`. Together with `SameSite=Lax`, this blocks cross-site requests.

### If the session ends while you are editing

The edit pages keep a draft of any unsaved change on your device as you type. When you save, or come back to the tab, and the session has ended, a login dialog appears over the page. Log in and the waiting changes are saved straight away; nothing you typed is lost. If you close the dialog instead, the draft stays on the device and comes back the next time you open that page. Demo uploads are retried the same way.

## Deploy with Caddy

Example layout: the code in `/srv/score-and-drop`, run by a `scoreanddrop` system user.

```sh
sudo useradd --system --home /srv/score-and-drop scoreanddrop
sudo git clone <your repo> /srv/score-and-drop        # or copy the folder
cd /srv/score-and-drop
sudo npm ci --omit=dev
sudo mkdir -p data && sudo chown -R scoreanddrop: data
sudo -u scoreanddrop DATA_DIR=/srv/score-and-drop/data npm run set-password

sudo cp deploy/score-and-drop.service /etc/systemd/system/
sudo systemctl enable --now score-and-drop

# Put your domain in deploy/Caddyfile, then:
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

The service listens on `127.0.0.1:3000` with `TRUST_PROXY=1`. Caddy obtains the certificate, forwards everything else to the app, and serves `/media/*` and `/static/*` straight from disk (with byte ranges, so audio can seek). Always run `set-password` as the service user with the same `DATA_DIR`, so it changes the same database.

**Backups:** copy `data/`. For a consistent copy of the database while it is running: `sqlite3 data/score-and-drop.sqlite ".backup backup.sqlite"`.

## Settings

| Variable | Default | |
|---|---|---|
| `PORT` | `3000` | |
| `HOST` | `127.0.0.1` | Keep it local behind Caddy |
| `DATA_DIR` | `./data` | Database and uploaded audio |
| `TRUST_PROXY` | unset | `1` behind Caddy or another proxy |

## Layout

```
src/server.js      routes, API, file serving
src/auth.js        scrypt, sessions, cookies, lockout
src/db.js          schema; first run seeds the 24-week plan from src/seed.js
src/views.js       server-rendered pages
public/static/     app.css (design-system tokens), app.js (player, editor, re-login)
scripts/           set-password
deploy/            Caddyfile, systemd unit
test/              node --test
```

## Notes

- Fonts load from Google Fonts. To host them yourself, add the `.woff2` files to `public/static/`, swap the `<link>` in `src/views.js` for `@font-face` rules, and drop `fonts.googleapis.com` / `fonts.gstatic.com` from the CSP in `src/server.js`.
- Reference tracks are links, not uploads: the site publishes your own audio only.
- Uploads accept MP3, WAV, FLAC, OGG, M4A and AAC up to 200 MB. The browser reads the waveform when you upload; if it cannot decode the file, the player draws a flat line.
