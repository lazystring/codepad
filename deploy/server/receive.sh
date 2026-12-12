#!/usr/bin/env bash
# The only thing the deploy key can do: sshd runs this whatever the client
# asks for. It reads a release (the tar.gz made by deploy/bundle.sh) from
# stdin, switches pad to it and restarts it. If the release does not
# become healthy, it goes back to the previous one and fails.
#
# The client's "command" is taken as the commit being deployed, and used
# only to name the release.
#
# The output ends up in public GitHub Actions logs, so pad's own log, which
# names rooms and people, is never printed.
set -euo pipefail
umask 022
cd "${PAD_ROOT:-/opt/pad}"

commit=${SSH_ORIGINAL_COMMAND:-}
keep=3
health_seconds=${PAD_HEALTH_SECONDS:-60}

fail() { echo "$*" >&2; exit 1; }

[[ $commit =~ ^[0-9a-f]{7,40}$ ]] || fail "expected a commit id"
release=$(date -u +%Y%m%d-%H%M%S)-${commit:0:7}

exec 9>.lock
flock -n 9 || fail "another deploy is running"

# Unpacked in a staging folder, so a broken upload never counts as a release.
rm -rf incoming
mkdir incoming
trap 'rm -rf incoming' EXIT
tar -xz --no-same-owner --no-same-permissions -C incoming || fail "could not unpack the upload"
[ -f incoming/pad.jar ] && [ -x incoming/runtime/bin/java ] || fail "the upload is not a pad release"

switch_to() { # releases/<id>
  ln -sfn "$1" current.new
  mv -T current.new current
}

restart_and_check() {
  sudo -n systemctl restart pad.service || return 1
  local deadline=$((SECONDS + health_seconds))
  while [ $SECONDS -lt $deadline ]; do
    [ "$(curl -fs -m 2 http://127.0.0.1:8081/health || true)" = ok ] && return 0
    sleep 1
  done
  return 1
}

previous=$(readlink current || true)
mv incoming "releases/$release"
switch_to "releases/$release"
if ! restart_and_check; then
  echo "release $release did not become healthy; on the server, see: sudo journalctl -u pad" >&2
  [ -n "$previous" ] || fail "there is no earlier release to go back to"
  switch_to "$previous"
  restart_and_check || fail "went back to $previous, but it is not healthy either: pad is DOWN"
  fail "went back to $previous, which is running"
fi

# Names start with the date, so the newest sort first.
ls -1 releases | sort -r | tail -n +$((keep + 1)) | while read -r old; do
  [ "releases/$old" = "$(readlink current)" ] || rm -rf "releases/$old"
done
echo "running $release"
