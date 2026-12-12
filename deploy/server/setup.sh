#!/usr/bin/env bash
# One-time server setup for pad. Run on the server, as the user who will
# deploy:
#
#   sudo bash setup.sh
#
# Safe to run again: it skips what is already there. It adds
#   - a 1 GB swap file, if the server has no swap
#   - a "pad" system user, and /opt/pad, owned by you
#   - the pad.service systemd unit
#   - permission for you to restart pad and read its log without a password
#   - an nginx site with a Let's Encrypt certificate
set -euo pipefail
cd "$(dirname "$0")"

DOMAIN=${DOMAIN:-pad.lazystring.dev}
DEPLOY_USER=${SUDO_USER:-}

fail() { echo "setup: $*" >&2; exit 1; }
step() { echo "==> $*"; }

# Check everything first, so a failure leaves the server untouched.
[ "$(id -u)" = 0 ] || fail "run this with sudo"
[ -n "$DEPLOY_USER" ] && [ "$DEPLOY_USER" != root ] || fail "run this with sudo from your own account, not as root"
for tool in nginx certbot rsync curl visudo; do
  command -v "$tool" >/dev/null || fail "$tool is not installed"
done
address=$(getent ahostsv4 "$DOMAIN" | awk 'NR == 1 { print $1 }') || true
[ -n "$address" ] || fail "$DOMAIN has no DNS record yet. Add an A record for it, wait a few minutes and run this again"
ip -4 -o addr | grep -qF " $address/" || fail "$DOMAIN points to $address, which is not this server"
nginx -t 2>/dev/null || fail "the current nginx configuration is broken (see: nginx -t); fix that first"
if ! systemctl is-active --quiet pad && ss -tln | grep -q ':8081 '; then
  fail "something else is already using port 8081"
fi

if [ "$(wc -l </proc/swaps)" -gt 1 ]; then
  step "swap: already there"
else
  step "swap: adding 1 GB at /swapfile"
  [ -e /swapfile ] && fail "/swapfile exists but is not in use; have a look at it first"
  fallocate -l 1G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi

step "user and folders"
id pad >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin pad
install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" -m 755 /opt/pad /opt/pad/releases

step "pad.service"
install -m 644 pad.service /etc/systemd/system/pad.service
systemctl daemon-reload
systemctl enable --quiet pad.service

step "letting $DEPLOY_USER restart pad and read its log"
rules=$(mktemp)
trap 'rm -f "$rules"' EXIT
systemctl_path=$(command -v systemctl)
journalctl_path=$(command -v journalctl)
cat >"$rules" <<RULES
$DEPLOY_USER ALL=(root) NOPASSWD: $systemctl_path restart pad.service
$DEPLOY_USER ALL=(root) NOPASSWD: $journalctl_path -u pad.service -n 50 --no-pager
RULES
visudo -cqf "$rules" || fail "the sudo rules did not pass visudo; nothing installed"
install -m 440 "$rules" /etc/sudoers.d/pad

site=/etc/nginx/sites-available/$DOMAIN
enabled=/etc/nginx/sites-enabled/$DOMAIN
if [ -e "$site" ]; then
  # certbot has edited this file, so it is not overwritten.
  step "nginx: $site already there"
else
  step "nginx: adding $site"
  sed "s/@DOMAIN@/$DOMAIN/" pad.nginx >"$site"
fi
ln -sfn "$site" "$enabled"
if ! nginx -t; then
  rm -f "$enabled"
  fail "nginx rejected the site, so it was disabled again; your other sites are unaffected"
fi
systemctl reload nginx

step "certificate"
certbot --nginx --non-interactive --redirect --keep-until-expiring -d "$DOMAIN"

echo
echo "Done. Now run deploy/deploy.sh on your own machine."
