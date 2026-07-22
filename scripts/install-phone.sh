#!/bin/bash
# Installs the freshly built APK onto a connected phone.
#
# Deliberately does NOT fail the build when no phone is around: `npm run release`
# is run far more often than the phone is connected, and a red error every time
# would train you to ignore it.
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
  echo "No phone connected — APK is on your Desktop, install it however you like."
  echo "To enable one-command installs:"
  echo "  Phone: Settings › System › Developer options › Wireless debugging (on)"
  echo "  Then:  $ADB pair <ip:port>     (use the pairing code shown on the phone)"
  echo "         $ADB connect <ip:port>"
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
