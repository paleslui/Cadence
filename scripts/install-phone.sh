#!/bin/bash
# Optional: installs the built APK onto a phone that already has wireless
# debugging paired.  NOT part of `npm run release` — adb requires Developer
# Options and a debugging listener to stay enabled, which is a poor trade on a
# hardened OS for the sake of skipping a file transfer.  Run it deliberately
# with `npm run phone` if you ever do enable debugging.
#
# The APK is signed locally with a key that never leaves this machine, so the
# phone gets an in-place update: same package, same signature, data preserved.
set -uo pipefail

ADB="$HOME/Library/Android/sdk/platform-tools/adb"
APK="$HOME/Desktop/cadence-release.apk"

[ -x "$ADB" ] || { echo "adb not found — skipping phone install."; exit 0; }
[ -f "$APK" ] || { echo "No APK at $APK — skipping."; exit 0; }

devices=$("$ADB" devices | tail -n +2 | grep -w "device" | wc -l | tr -d ' ')

if [ "$devices" -eq 0 ]; then
  echo ""
  echo "No phone connected. The APK is at $APK — send it over and tap to install."
  exit 0
fi

echo ""
echo "Installing to phone…"
if "$ADB" install -r "$APK"; then
  echo "Installed. Existing data preserved."
else
  echo ""
  echo "Install failed. If it mentions signatures, the phone still has a build"
  echo "signed with a different key — export a backup, uninstall, and reinstall."
  exit 0   # still don't fail the release: the APK itself is fine
fi
