# Score & Drop

A private weekly log of learning cinematic bass music in FL Studio: a page for each of the 24 weeks where you tick off steps, time your practice, write notes and upload demos and reference tracks, plus the guide and the references used along the way. Built on the Score & Drop design system.

- **Node 20+**, one dependency (`better-sqlite3`), no framework.
- **SQLite** database and uploaded audio live in `data/` (set `DATA_DIR` to move it).
- **Caddy** in front for HTTPS, compression and static files.
- **One account**, created from the server's terminal. There is no sign-up page.
- **Private**: every page, API call and audio file needs that account. Visitors only see the login page, and search engines are told not to index it.

## Run it locally

```sh
npm install
npm run set-password      # create the account
npm run dev               # http://127.0.0.1:3000, restarts on code changes
npm test                  # privacy, auth rules, cookies, lockout, uploads, timer
```

Log in at `/login` (any page sends you there). Then each week's page is where you keep the log; there is no separate editor:

- **Steps:** tap a step to mark it done, or press **↺ Later** to send it to that week's Later list.
- **Status:** planned, in progress or done, in the top corner.
- **Practice timer:** **▶ Start a session** on a week (or on the home page's current week). It shows in the header on every page and keeps running through reloads and closed tabs, because its start time is kept on the server. **■ Stop** adds the time to that week. A timer left running more than 4 hours asks how long you actually practised; under a minute is not logged. **Adjust the hours** fixes the total by hand.
- **Notes:** saved as you type.
- **Demos and reference tracks:** drop an audio file on **Add demo** or **Add the reference track**, or click to choose one. Reference tracks show as a **REF** tab in the demo player; switching tabs keeps the playhead, so you can compare the same bar. **Rename or delete files** is under the player.

The plan itself (week titles, goals, steps, where to look, month titles, guide, references, site name and introduction) is read-only on the site. It lives in `src/seed.js` and `src/guide.js`, and is written into the database on first run.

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

Notes keep a draft on your device as you type. If a save finds the session has ended, a login dialog appears over the page. Log in and the waiting change is saved straight away; nothing you typed is lost. If you close the dialog instead, the draft stays on the device and is saved the next time you open that page. Step ticks, timer and uploads ask you to log in the same way, then carry on.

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

The service listens on `127.0.0.1:3000` with `TRUST_PROXY=1`. Caddy obtains the certificate, serves `/static/*` straight from disk, and forwards everything else to the app, audio included: the app checks the session before serving any file from `data/media/`, with byte ranges so audio can seek. Always run `set-password` as the service user with the same `DATA_DIR`, so it changes the same database.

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
src/seed.js        the plan: weeks, steps, months, references, site name
src/views.js       server-rendered pages
src/guide.js       the guide's general chapters (routine, rules, warm-up, glossary…)
public/static/     app.css (design-system tokens), app.js (player, autosave, uploads, timer, re-login)
scripts/           set-password
deploy/            Caddyfile, systemd unit
test/              node --test
```

## Notes

- Fonts load from Google Fonts. To host them yourself, add the `.woff2` files to `public/static/`, swap the `<link>` in `src/views.js` for `@font-face` rules, and drop `fonts.googleapis.com` / `fonts.gstatic.com` from the CSP in `src/server.js`.
- Reference tracks are uploads, like demos. They are other people's music, so keep the site private (it is by default) and don't share the account.
- Uploads accept MP3, WAV, FLAC, OGG, M4A and AAC up to 200 MB. The browser reads the waveform when you upload; if it cannot decode the file, the player draws a flat line.
