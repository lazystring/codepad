#!/usr/bin/env bash
# Builds pad and deploys it. See "Deploying" in README.md.
set -euo pipefail
cd "$(dirname "$0")/.."

TARGET=${PAD_TARGET:-chrome@lazystring.xyz}
URL=${PAD_URL:-https://pad.lazystring.dev}

if [ -n "$(git status --porcelain)" ]; then
  echo "deploy: commit or stash your changes first, so the release matches a commit" >&2
  exit 1
fi
ssh "$TARGET" test -d /opt/pad/releases || {
  echo "deploy: $TARGET is not set up (or not reachable); see the README" >&2
  exit 1
}

echo "==> building"
(cd web && npm ci --no-audit --no-fund && npm run build)
(cd server && clojure -T:build uber)

# A Java runtime with only the modules pad needs. The server's own Java is
# too old, and this is a quarter of the size of a full one.
java_home=$(java -XshowSettings:properties -version 2>&1 | awk '$1 == "java.home" { print $3 }')
java_version=$(java -XshowSettings:properties -version 2>&1 | awk '$1 == "java.version" { print $3 }')
runtime=deploy/build/runtime-$java_version
if [ ! -x "$runtime/bin/java" ]; then
  mkdir -p deploy/build
  rm -rf "$runtime"
  "$java_home/bin/jlink" --add-modules java.base,java.desktop,java.sql,jdk.unsupported \
    --strip-debug --no-man-pages --no-header-files --compress zip-6 --output "$runtime"
fi

release=$(date -u +%Y%m%d-%H%M%S)-$(git rev-parse --short HEAD)
echo "==> uploading $release"
# To a staging folder, so an interrupted upload never looks like a release.
# Files unchanged since the current release are hard-linked, not sent again.
ssh "$TARGET" mkdir -p /opt/pad/incoming
rsync -az --no-owner --no-group --chmod=go+rX --delete --link-dest=/opt/pad/current/runtime/ \
  "$runtime/" "$TARGET:/opt/pad/incoming/runtime/"
rsync -az --no-owner --no-group --chmod=go+r server/target/pad.jar "$TARGET:/opt/pad/incoming/"

echo "==> restarting"
ssh "$TARGET" bash -s -- "$release" <deploy/server/activate.sh

if [ "$(curl -fsS -m 10 "$URL/health" || true)" = ok ]; then
  echo "==> live at $URL"
else
  echo "deploy: pad is running, but $URL/health does not answer; check nginx and DNS" >&2
  exit 1
fi
