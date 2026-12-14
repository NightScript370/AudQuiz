#!/usr/bin/env bash
# AudQuiz deploy script for Ubuntu servers.
#
#   ./deploy.sh            first run: checks/installs what's needed, asks for the domain,
#                          creates the database, builds, and sets up the service + nginx (+ HTTPS)
#                          later runs: pulls the latest code, rebuilds, migrates and restarts
#   ./deploy.sh --no-pull  same, without "git pull"
#
# Run it as your normal user (not root) from the cloned repository. It asks for your
# sudo password when a step needs it.

set -euo pipefail

APP=audquiz
SERVICE_FILE=/etc/systemd/system/$APP.service
NGINX_SITE=/etc/nginx/sites-available/$APP
NGINX_LINK=/etc/nginx/sites-enabled/$APP
NVM_INSTALL_URL=https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh
MIN_NODE_MAJOR=20

# ---------- helpers ----------

bold() { printf '\n\033[1m%s\033[0m\n' "$*"; }
info() { printf '  %s\n' "$*"; }
warn() { printf '\033[33m  ! %s\033[0m\n' "$*"; }
die() { printf '\033[31m  ✗ %s\033[0m\n' "$*" >&2; exit 1; }

# ask "Question?" [Y|N]  -> returns 0 for yes
ask() {
  local q=$1 def=${2:-N} hint answer
  [[ $def == Y ]] && hint='[Y/n]' || hint='[y/N]'
  read -r -p "  $q $hint " answer || true
  answer=${answer:-$def}
  [[ $answer =~ ^[Yy] ]]
}

apt_install() {
  sudo apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y "$@"
}

# Offers to install a missing apt package; exits if the user declines.
require_pkg() {
  local cmd=$1 pkgs=$2 what=$3
  if command -v "$cmd" >/dev/null 2>&1; then
    info "✓ $what"
    return
  fi
  warn "$what is not installed."
  ask "Install it now (sudo apt-get install $pkgs)?" Y || die "$what is required. Install it and run this script again."
  # shellcheck disable=SC2086
  apt_install $pkgs
}

# nvm's scripts don't work under "set -eu", so it is relaxed around every nvm call.
nvm_run() {
  set +eu
  nvm "$@"
  local rc=$?
  set -eu
  return $rc
}

load_nvm() {
  export NVM_DIR=${NVM_DIR:-$HOME/.nvm}
  [[ -s $NVM_DIR/nvm.sh ]] || return 1
  set +eu
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh"
  set -eu
}

node_major() {
  command -v node >/dev/null 2>&1 || { echo 0; return; }
  node -p 'process.versions.node.split(".")[0]'
}

env_get() { # env_get KEY  (reads the project's .env)
  grep -E "^$1=" .env | tail -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'
}

port_in_use() { ss -ltnH "sport = :$1" | grep -q .; }

# Installs a root-owned file only if its content changed. Returns 0 if it changed.
install_if_changed() {
  local tmp=$1 dest=$2
  if sudo test -f "$dest" && sudo cmp -s "$tmp" "$dest"; then
    rm -f "$tmp"
    return 1
  fi
  sudo install -m 644 "$tmp" "$dest"
  rm -f "$tmp"
  return 0
}

# ---------- steps ----------

update_code() {
  bold "Getting the latest code"
  if [[ ! -d .git ]]; then
    warn "Not a git checkout; skipping git pull."
    return
  fi
  git pull --ff-only
  # Run the freshly pulled version of this script for the rest of the work.
  exec bash "$PWD/deploy.sh" --no-pull
}

check_requirements() {
  bold "Checking what's installed"
  [[ -f /etc/os-release ]] && . /etc/os-release && info "System: ${PRETTY_NAME:-unknown}"
  command -v apt-get >/dev/null 2>&1 || die "This script is written for Ubuntu/Debian (apt)."

  require_pkg curl curl "curl"

  # Node, through nvm.
  if ! load_nvm; then
    warn "nvm (Node version manager) is not installed."
    ask "Install nvm now (from $NVM_INSTALL_URL)?" Y || die "Node is required. Install it and run this script again."
    curl -fsSL "$NVM_INSTALL_URL" | bash
    load_nvm || die "nvm did not install correctly."
  fi
  if (( $(node_major) < MIN_NODE_MAJOR )); then
    warn "Node $MIN_NODE_MAJOR or newer is not installed (found: $(node -v 2>/dev/null || echo none))."
    ask "Install the current Node LTS with nvm?" Y || die "Node $MIN_NODE_MAJOR+ is required."
    nvm_run install --lts
    nvm_run alias default 'lts/*'
  fi
  info "✓ Node $(node -v) ($(command -v node))"

  require_pkg psql "postgresql" "PostgreSQL"
  if ! systemctl is-active --quiet postgresql; then
    warn "PostgreSQL is installed but not running."
    ask "Start it now?" Y || die "PostgreSQL must be running."
    sudo systemctl enable --now postgresql
  fi

  require_pkg redis-server redis-server "Redis (keeps live games through restarts)"
  if ! systemctl is-active --quiet redis-server; then
    warn "Redis is installed but not running."
    ask "Start it now?" Y || die "Redis must be running."
    sudo systemctl enable --now redis-server
  fi

  require_pkg nginx nginx "nginx"
  require_pkg certbot "certbot python3-certbot-nginx" "certbot (HTTPS certificates)"
  if ! dpkg -s python3-certbot-nginx >/dev/null 2>&1; then
    warn "certbot's nginx plugin is not installed."
    ask "Install it now (sudo apt-get install python3-certbot-nginx)?" Y || die "The nginx plugin is needed for HTTPS."
    apt_install python3-certbot-nginx
  fi
  info "✓ certbot nginx plugin"
}

first_time_config() {
  bold "First-time setup"

  local domain=""
  while [[ -z $domain ]]; do
    read -r -p "  Domain for AudQuiz (e.g. quiz.example.com): " domain
    domain=$(echo "$domain" | tr '[:upper:]' '[:lower:]' | sed -E 's#^https?://##; s#/.*$##')
    [[ $domain =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || { warn "That doesn't look like a domain."; domain=""; }
  done

  local port=3000
  while port_in_use "$port"; do
    warn "Port $port is already used by another program on this server."
    read -r -p "  Port for AudQuiz to listen on (only nginx talks to it): " port
    [[ $port =~ ^[0-9]+$ ]] || port=0
  done
  info "AudQuiz will listen on 127.0.0.1:$port"

  # Database: a dedicated user with a random password (hex, so it needs no escaping).
  local db=audquiz dbuser=audquiz dbpass
  dbpass=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
  if sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='$dbuser'" | grep -q 1; then
    warn "The database user '$dbuser' already exists (probably from an earlier setup)."
    ask "Give it a new random password for this installation?" Y || die "Set DATABASE_URL in .env yourself (see .env.example), then run this script again."
    sudo -u postgres psql -qc "ALTER ROLE $dbuser WITH LOGIN PASSWORD '$dbpass'"
  else
    sudo -u postgres psql -qc "CREATE ROLE $dbuser WITH LOGIN PASSWORD '$dbpass'"
    info "✓ Created database user '$dbuser'"
  fi
  if sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='$db'" | grep -q 1; then
    info "✓ Database '$db' already exists; keeping it"
  else
    sudo -u postgres createdb -O "$dbuser" "$db"
    info "✓ Created database '$db'"
  fi

  umask 077
  cat > .env <<EOF
# Written by deploy.sh on $(date -u +%Y-%m-%d). See .env.example for what each setting means.
DATABASE_URL="postgresql://$dbuser:$dbpass@localhost:5432/$db?schema=public"
PORT=$port
UPLOAD_DIR=uploads
MAX_UPLOAD_MB=20
PUBLIC_URL=https://$domain
EOF
  umask 022
  info "✓ Wrote .env (readable only by you)"
}

build_app() {
  bold "Installing and building"
  npm ci --no-audit --no-fund
  npm run db:generate -w server
  npm run db:deploy
  npm run build
}

setup_service() {
  bold "Background service"
  local node_bin port tmp
  node_bin=$(command -v node)
  port=$(env_get PORT)
  tmp=$(mktemp)
  cat > "$tmp" <<EOF
[Unit]
Description=AudQuiz live quiz server
After=network.target postgresql.service redis-server.service
Requires=postgresql.service
Wants=redis-server.service

[Service]
Type=simple
User=$(id -un)
WorkingDirectory=$PWD
Environment=NODE_ENV=production
Environment=AUDQUIZ_RELEASE=$(git rev-parse --short HEAD 2>/dev/null || echo unknown)
# On stop it saves every live game to Redis before exiting.
TimeoutStopSec=15
ExecStart=$node_bin server/dist/index.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
  if install_if_changed "$tmp" "$SERVICE_FILE"; then
    sudo systemctl daemon-reload
    info "✓ Service file written ($SERVICE_FILE)"
  fi
  sudo systemctl enable --quiet "$APP"
  sudo systemctl restart "$APP"

  # Wait for it to answer.
  for _ in $(seq 1 20); do
    if curl -fsS "http://127.0.0.1:$port/api/health" >/dev/null 2>&1; then
      info "✓ AudQuiz is running on port $port"
      return
    fi
    sleep 1
  done
  sudo journalctl -u "$APP" -n 30 --no-pager || true
  die "AudQuiz did not start. The log above should say why."
}

setup_nginx() {
  bold "nginx"
  local domain port maxmb tmp
  domain=$(env_get PUBLIC_URL | sed -E 's#^https?://##; s#/.*$##')
  port=$(env_get PORT)
  maxmb=$(env_get MAX_UPLOAD_MB)

  # Written once: certbot adds its HTTPS lines to this file, so later runs leave it alone.
  if sudo test -f "$NGINX_SITE"; then
    info "✓ Site config exists ($NGINX_SITE); leaving it as is"
  else
    if grep -rqsE "server_name[^;]*[[:space:]]$domain[[:space:];]" /etc/nginx/sites-enabled/ /etc/nginx/conf.d/; then
      die "Another nginx site already uses $domain. Remove or rename it first."
    fi
    tmp=$(mktemp)
    cat > "$tmp" <<EOF
# AudQuiz — written by deploy.sh
map \$http_upgrade \$audquiz_connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 80;
    listen [::]:80;
    server_name $domain;

    client_max_body_size ${maxmb:-20}m;

    location / {
        proxy_pass http://127.0.0.1:$port;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$audquiz_connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 1h;
        proxy_send_timeout 1h;
    }
}
EOF
    sudo install -m 644 "$tmp" "$NGINX_SITE"
    rm -f "$tmp"
    info "✓ Wrote $NGINX_SITE"
  fi
  sudo ln -sfn "$NGINX_SITE" "$NGINX_LINK"
  if ! sudo nginx -t 2>/tmp/audquiz-nginx-test; then
    cat /tmp/audquiz-nginx-test
    sudo rm -f "$NGINX_LINK"
    die "nginx rejected the configuration, so AudQuiz's site was switched off again. Nothing else was changed."
  fi
  sudo systemctl reload nginx
  info "✓ nginx serves http://$domain"

  # HTTPS
  if sudo grep -q "ssl_certificate" "$NGINX_SITE"; then
    info "✓ HTTPS is set up"
    return
  fi
  local resolved
  resolved=$(getent ahostsv4 "$domain" | awk 'NR==1{print $1}')
  info "HTTPS isn't set up yet. $domain points to: ${resolved:-nothing yet}; this server's addresses: $(hostname -I)"
  if ask "Get a free HTTPS certificate for $domain now (certbot)? The domain must already point to this server." Y; then
    sudo certbot --nginx -d "$domain" --redirect
    sudo systemctl reload nginx
    info "✓ HTTPS enabled"
  else
    warn "Skipped. Run this script again (or: sudo certbot --nginx -d $domain --redirect) once the domain points here."
  fi
}

# Signing in with GitHub: asks for the OAuth App's keys once, if .env doesn't have them yet.
github_config() {
  [[ -n $(env_get GITHUB_CLIENT_ID) ]] && { info "✓ GitHub sign-in is set up"; return; }
  bold "GitHub sign-in"
  local url; url=$(env_get PUBLIC_URL)
  info "Accounts use GitHub. Create an OAuth App at https://github.com/settings/developers with:"
  info "  Homepage URL:               $url"
  info "  Authorization callback URL: $url/api/auth/github/callback"
  if ! ask "Enter its Client ID and a client secret now?" Y; then
    warn "Skipped: nobody can sign in, so nobody can keep quizzes online. Run ./deploy.sh again to set it up."
    return
  fi
  local id secret email
  read -r -p "  Client ID: " id
  read -r -s -p "  Client secret (not shown): " secret; echo
  read -r -p "  Your email on GitHub (that account gets no quiz cap and takes over the quizzes made before accounts): " email
  [[ -n $id && -n $secret ]] || { warn "Client ID or secret missing; skipped."; return; }
  {
    echo ""
    echo "# GitHub sign-in (added by deploy.sh on $(date -u +%Y-%m-%d))"
    echo "GITHUB_CLIENT_ID=$id"
    echo "GITHUB_CLIENT_SECRET=$secret"
    echo "ADMIN_EMAIL=$email"
  } >> .env
  info "✓ Added GitHub sign-in to .env"
}

# Redis: live games are saved there so a deploy or crash doesn't end them.
redis_config() {
  [[ -n $(env_get REDIS_URL) ]] && { info "✓ Live games are saved to Redis"; return; }
  {
    echo ""
    echo "# Live games are saved here so they survive restarts (added by deploy.sh on $(date -u +%Y-%m-%d))"
    echo "REDIS_URL=redis://127.0.0.1:6379"
  } >> .env
  info "✓ Added REDIS_URL to .env"
}

# Sentry error reports: asks for a DSN once. Leaving it empty keeps them off (and isn't asked again).
sentry_config() {
  grep -qE '^SENTRY_DSN=' .env && { [[ -n $(env_get SENTRY_DSN) ]] && info "✓ Error reports go to Sentry" || info "✓ Error reports are off (set SENTRY_DSN in .env to turn them on)"; return; }
  bold "Error reports (optional)"
  info "AudQuiz can send error reports to Sentry (https://sentry.io), from the server and from browsers."
  info "Create a project there (platform: Node.js) and copy its DSN. Leave it empty to keep reports off."
  local dsn
  read -r -p "  Sentry DSN: " dsn
  {
    echo ""
    echo "# Sentry error reports; empty = off (added by deploy.sh on $(date -u +%Y-%m-%d))"
    echo "SENTRY_DSN=$dsn"
  } >> .env
  [[ -n $dsn ]] && info "✓ Added Sentry to .env" || info "✓ Error reports stay off"
}

legal_config() {
  [[ -n $(env_get LEGAL_NAME) && -n $(env_get CONTACT_EMAIL) ]] && { info "✓ Legal pages are set up"; return; }
  bold "Legal pages"
  info "The Terms, Privacy and Copyright pages name who runs the site and give a contact email (both shown publicly)."
  if ! ask "Enter them now?" Y; then
    warn "Skipped: the legal pages show placeholders. Run ./deploy.sh again to set them."
    return
  fi
  local name email
  read -r -p "  Your full name (or company): " name
  read -r -p "  Public contact email (privacy, legal and copyright requests): " email
  [[ -n $name && -n $email ]] || { warn "Name or email missing; skipped."; return; }
  {
    echo ""
    echo "# Legal pages (added by deploy.sh on $(date -u +%Y-%m-%d))"
    echo "LEGAL_NAME=\"$name\""
    echo "CONTACT_EMAIL=$email"
  } >> .env
  info "✓ Added the legal pages' name and email to .env"
}

main() {
  cd "$(dirname "$(readlink -f "$0")")"
  [[ -f package.json && -d server ]] || die "Run this from the AudQuiz repository."
  if [[ $(id -u) -eq 0 ]]; then
    warn "You're running this as root; AudQuiz would then run as root too."
    ask "Continue anyway?" N || die "Run it as your normal user; it asks for sudo when needed."
  fi

  local pull=1
  [[ ${1:-} == --no-pull ]] && pull=0
  (( pull )) && update_code

  check_requirements
  bold "sudo"
  info "Some steps need administrator rights."
  sudo -v

  if [[ -f .env ]]; then
    info "✓ Using the existing .env"
  else
    first_time_config
  fi
  github_config
  legal_config
  redis_config
  sentry_config

  build_app
  setup_service
  setup_nginx

  bold "Done"
  info "AudQuiz: $(env_get PUBLIC_URL)"
  info "Logs:    sudo journalctl -u $APP -f    (errors only: sudo journalctl -u $APP -p err)"
  info "Health:  $(env_get PUBLIC_URL)/api/health  (point an uptime monitor here)"
  info "Update:  ./deploy.sh"
}

main "$@"
exit
