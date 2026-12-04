#!/usr/bin/env bash
# Install or update this app on a Debian/Ubuntu server. Re-running it updates.
#
#   sudo bash deploy/install.sh music.example.com          # first install (asks for the account)
#   sudo bash deploy/install.sh                            # update, keeps the domain
#   sudo bash deploy/install.sh DOMAIN --data ~/old-data   # also replace data/ (old one kept as data.bak-*)
#
# Installs Node 22, build tools and Caddy if missing, copies the code to /srv/$APP, runs it as a
# systemd service on 127.0.0.1:$PORT, and adds a Caddy site for DOMAIN (HTTPS is automatic).
set -euo pipefail

# --- app settings -------------------------------------------------------------
APP=score-and-drop
PORT=3000
BUILD=0                                           # 1: npm run build after install
DB=data/score-and-drop.sqlite                     # relative to /srv/$APP
APP_ENV=(DATA_DIR=/srv/$APP/data)                 # env for set-password (the unit sets the same)
SET_PASSWORD=scripts/set-password.js
EXCLUDES=(/node_modules /data /.git)
# ------------------------------------------------------------------------------

DEST=/srv/$APP
SRC=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
die() { echo "install: $*" >&2; exit 1; }
step() { printf '\n== %s\n' "$*"; }

DOMAIN="" DATA_FROM=""
while [[ $# -gt 0 ]]; do
  case $1 in
    --data) DATA_FROM=$(realpath "${2:?--data needs a folder}"); shift 2 ;;
    -*) die "unknown option $1" ;;
    *) DOMAIN=$1; shift ;;
  esac
done
[[ $EUID -eq 0 ]] || die "run it with sudo"
[[ -z $DOMAIN || $DOMAIN =~ ^[A-Za-z0-9.-]+$ ]] || die "not a domain: $DOMAIN"
[[ -z $DATA_FROM || -d $DATA_FROM ]] || die "no such folder: $DATA_FROM"
SITE=/etc/caddy/sites/$APP.caddy
[[ -n $DOMAIN || -f $SITE ]] || die "first install needs the domain: sudo bash $0 your.domain"

# --- prerequisites --------------------------------------------------------------
has() { command -v "$1" >/dev/null; }
node_ok() { has node && [[ $(node -p 'process.versions.node.split(".")[0]') -ge 20 ]]; }
if ! node_ok || ! has caddy || ! has rsync || ! has g++; then
  has apt-get || die "install Node 20+, Caddy, rsync and g++ first (no apt-get here)"
  step "Installing prerequisites"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -q
  apt-get install -yq ca-certificates curl gnupg rsync python3 make g++
  if ! node_ok; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
    apt-get install -yq nodejs
  fi
  if ! has caddy; then
    apt-get install -yq debian-keyring debian-archive-keyring apt-transport-https
    curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -q
    apt-get install -yq caddy
  fi
fi
NODE=$(command -v node)

# --- code -----------------------------------------------------------------------
step "Copying code to $DEST"
id -u "$APP" >/dev/null 2>&1 || useradd --system --home-dir "$DEST" --no-create-home --shell /usr/sbin/nologin "$APP"
mkdir -p "$DEST"
if [[ $SRC != "$DEST" ]]; then
  rsync -a --delete --no-owner --no-group "${EXCLUDES[@]/#/--exclude=}" "$SRC/" "$DEST/"
fi
cd "$DEST"

step "Installing dependencies"
if [[ $BUILD == 1 ]]; then
  npm ci --no-audit --no-fund
  npm run build
  npm prune --omit=dev --no-audit --no-fund
else
  npm ci --omit=dev --no-audit --no-fund
fi

# --- data -----------------------------------------------------------------------
if [[ -n $DATA_FROM ]]; then
  step "Replacing data/ with $DATA_FROM"
  systemctl stop "$APP" 2>/dev/null || true
  [[ -d data ]] && mv data "data.bak-$(date +%Y%m%d-%H%M%S)"
  rsync -a --no-owner --no-group "$DATA_FROM/" data/
fi
mkdir -p data
chown -R "$APP:" data
chmod 750 data

has_account() {
  runuser -u "$APP" -- "$NODE" -e '
    const f = process.argv[1];
    if (!require("fs").existsSync(f)) process.exit(1);
    try { process.exit(new (require("better-sqlite3"))(f).prepare("SELECT 1 FROM account").get() ? 0 : 1); }
    catch { process.exit(1); }' "$DEST/$DB"
}
if ! has_account; then
  step "Creating the account"
  if [[ -t 0 ]]; then
    runuser -u "$APP" -- env "${APP_ENV[@]}" "$NODE" "$SET_PASSWORD"
  else
    echo "No account yet. Create it with: sudo bash $DEST/deploy/install.sh (from a terminal)"
  fi
fi

# --- service ----------------------------------------------------------------------
step "Starting $APP.service"
sed "s#/usr/bin/node#$NODE#" "deploy/$APP.service" > "/etc/systemd/system/$APP.service"
systemctl daemon-reload
systemctl enable -q "$APP"
systemctl restart "$APP"
for _ in $(seq 20); do
  curl -fso /dev/null "http://127.0.0.1:$PORT/" && break
  sleep 0.5
done || true
curl -fso /dev/null "http://127.0.0.1:$PORT/" || die "the app did not answer on port $PORT; see: journalctl -u $APP -n 50"

# --- caddy ------------------------------------------------------------------------
step "Configuring Caddy"
mkdir -p /etc/caddy/sites
[[ -n $DOMAIN ]] && sed "s/__DOMAIN__/$DOMAIN/g" deploy/Caddyfile > "$SITE"
CADDYFILE=/etc/caddy/Caddyfile
IMPORT='import /etc/caddy/sites/*.caddy'
if ! grep -qxF "$IMPORT" "$CADDYFILE" 2>/dev/null; then
  if [[ -f $CADDYFILE ]] && grep -q 'The Caddyfile is an easy way' "$CADDYFILE"; then
    mv "$CADDYFILE" "$CADDYFILE.default"           # the package's placeholder site on :80
  fi
  printf '%s\n' "$IMPORT" >> "$CADDYFILE"
fi
caddy validate --config "$CADDYFILE" --adapter caddyfile >/dev/null
systemctl enable -q caddy
systemctl reload caddy 2>/dev/null || systemctl restart caddy

step "Done: https://$(awk 'NF && $1 !~ /^#/ {print $1; exit}' "$SITE")"
