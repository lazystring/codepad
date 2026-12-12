#!/usr/bin/env bash
# Packs server/target/pad.jar and a trimmed Java runtime into
# deploy/build/pad.tar.gz, which is what the server receives. GitHub
# Actions runs this; JAVA_HOME must be a Java 21 JDK.
set -euo pipefail
cd "$(dirname "$0")/.."

out=deploy/build
rm -rf "$out"
mkdir -p "$out/release"
cp server/target/pad.jar "$out/release/"

# Only the modules pad needs: a quarter of the size of a full JDK, and the
# server needs no Java of its own.
"$JAVA_HOME/bin/jlink" --add-modules java.base,java.desktop,java.sql,jdk.unsupported \
  --strip-debug --no-man-pages --no-header-files --compress zip-6 --output "$out/release/runtime"

tar -czf "$out/pad.tar.gz" -C "$out/release" pad.jar runtime
