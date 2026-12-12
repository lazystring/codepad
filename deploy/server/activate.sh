#!/usr/bin/env bash
# Runs on the server, sent over SSH by deploy.sh: turns the files uploaded
# to incoming/ into a release, switches pad to it and restarts it. If the release does not become
# healthy, goes back to the previous one and fails.
set -euo pipefail
cd "${PAD_ROOT:-/opt/pad}"

release=$1
keep=3
health_seconds=${PAD_HEALTH_SECONDS:-60}
previous=$(readlink current || true)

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

mv incoming "releases/$release"
switch_to "releases/$release"
if ! restart_and_check; then
  echo "release $release did not become healthy. Its log:" >&2
  sudo -n journalctl -u pad.service -n 50 --no-pager >&2 || true
  if [ -z "$previous" ]; then
    echo "there is no earlier release to go back to" >&2
  else
    switch_to "$previous"
    if restart_and_check; then
      echo "went back to $previous, which is running" >&2
    else
      echo "went back to $previous, but it is not healthy either: pad is DOWN" >&2
    fi
  fi
  exit 1
fi

# Names start with the date, so the newest sort first.
ls -1 releases | sort -r | tail -n +$((keep + 1)) | while read -r old; do
  [ "releases/$old" = "$(readlink current)" ] || rm -rf "releases/$old"
done
echo "running $release"
