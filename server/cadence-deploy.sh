#!/bin/bash
# Forced command for the GitHub Actions deploy key.
#
# Installed on the server at ~/bin/cadence-deploy and pinned in authorized_keys
# with:  command="/home/janaki5/bin/cadence-deploy",restrict
#
# The hosting account carries 21 sites. A deploy key that only ever needs to
# replace one file should not be able to reach any of the others -- nor sync.php,
# config.php, or the encrypted store. With this forced command the key gets no
# shell and no file access: it can do exactly one thing, with one file, and only
# if that file looks like the app.
set -euo pipefail

DEST="/home/janaki5/www/cadence.novus-opus.ch/index.html"

umask 022
TMP="$(mktemp "${DEST}.new.XXXXXX")"
cleanup() { rm -f "$TMP"; }
trap cleanup EXIT

# Take the upload from stdin, capped so a runaway transfer can't fill the disk.
head -c 4000000 > "$TMP"

size=$(wc -c < "$TMP" | tr -d ' ')
if [ "$size" -lt 100000 ]; then
  echo "rejected: only $size bytes -- the bundle is broken" >&2
  exit 1
fi
if ! head -c 200 "$TMP" | grep -qi "<!doctype html"; then
  echo "rejected: not an HTML document" >&2
  exit 1
fi
if ! grep -qi "cadence" "$TMP"; then
  echo "rejected: missing app markers" >&2
  exit 1
fi

chmod 644 "$TMP"
mv "$TMP" "$DEST"
trap - EXIT
echo "deployed $size bytes"
