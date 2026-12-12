#!/usr/bin/env bash
# One-time server setup for pad. Run on the server, from a copy of this
# folder that also holds deploy_key.pub, the public half of the key GitHub
# Actions deploys with:
#
#   sudo bash setup.sh
#
# Safe to run again: it skips what is already there. It adds
#   - a 1 GB swap file, if the server has no swap
#   - a "pad" user, which runs the app, and /opt/pad
#   - a "pad-deploy" user for GitHub Actions. Its key can only hand in a
#     release (receive.sh); it cannot log in, and its only sudo right is
#     restarting pad
#   - the pad.service systemd unit
#   - an nginx site with a Let's Encrypt certificate
set -euo pipefail
cd "$(dirname "$0")"

DOMAIN=${DOMAIN:-pad.lazystring.dev}

fail() { echo "setup: $*" >&2; exit 1; }
step() { echo "==> $*"; }

# Check everything first, so a failure leaves the server untouched.
[ "$(id -u)" = 0 ] || fail "run this with sudo"
[ -f deploy_key.pub ] || fail "deploy_key.pub is missing next to this script; see the README"
[ "$(wc -l <deploy_key.pub)" -le 1 ] && ssh-keygen -lf deploy_key.pub >/dev/null || fail "deploy_key.pub is not a single public key"
for tool in nginx certbot curl flock visudo; do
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

step "users and folders"
id pad >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin pad
# sshd needs a real shell to run receive.sh.
id pad-deploy >/dev/null 2>&1 || useradd --system --no-create-home --home-dir /var/lib/pad-deploy --shell /bin/bash pad-deploy
install -d -o pad-deploy -g pad-deploy -m 755 /opt/pad /opt/pad/releases

step "deploy key"
# All of this belongs to root, so a release cannot loosen its own limits.
install -d -m 755 /usr/local/lib/pad /var/lib/pad-deploy /var/lib/pad-deploy/.ssh
install -m 755 receive.sh /usr/local/lib/pad/receive.sh
echo "restrict,command=\"/usr/local/lib/pad/receive.sh\" $(cat deploy_key.pub)" >/var/lib/pad-deploy/.ssh/authorized_keys
chmod 644 /var/lib/pad-deploy/.ssh/authorized_keys

step "pad.service"
install -m 644 pad.service /etc/systemd/system/pad.service
systemctl daemon-reload
systemctl enable --quiet pad.service

step "letting pad-deploy restart pad"
rules=$(mktemp)
trap 'rm -f "$rules"' EXIT
echo "pad-deploy ALL=(root) NOPASSWD: $(command -v systemctl) restart pad.service" >"$rules"
visudo -cqf "$rules" || fail "the sudo rule did not pass visudo; not installed"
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
echo "Done. pad goes live with the next deploy from GitHub Actions."
