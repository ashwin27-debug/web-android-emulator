#!/usr/bin/env bash
set -euo pipefail

# Lightweight Play Store access for ReDroid (Oracle ARM64 / local Linux)
# Installs official Aurora Store (open-source Google Play client) + F-Droid over ADB,
# and checks whether native Google Play Store (GApps) is already present.
SERIAL="${1:-127.0.0.1:5555}"
adb connect "$SERIAL" >/dev/null || true

echo "==> Checking existing store packages on $SERIAL..."
PKGS="$(adb -s "$SERIAL" shell pm list packages || true)"
if echo "$PKGS" | grep -q "com.android.vending"; then
  echo "    [OK] Native Google Play Store (com.android.vending) is installed!"
  GSF_ID="$(adb -s "$SERIAL" shell sqlite3 /data/data/com.google.android.gsf/databases/gservices.db "select value from main where name = 'android_id';" 2>/dev/null || true)"
  if [ -n "$GSF_ID" ]; then
    echo "    If Play Protect says uncertified, register this Android ID:"
    echo "      $GSF_ID"
    echo "      at https://www.google.com/android/uncertified/"
  fi
  exit 0
fi

echo "==> Installing lightweight Aurora Store (from official F-Droid API)..."
VER="$(curl -fsSL https://f-droid.org/api/v1/packages/com.aurora.store | python3 -c "import json,sys; print(json.load(sys.stdin)['suggestedVersionCode'])")"
TMP_AURORA="$(mktemp /tmp/aurora_XXXX.apk)"
curl -fsSL "https://f-droid.org/repo/com.aurora.store_${VER}.apk" -o "$TMP_AURORA"
adb -s "$SERIAL" install -r "$TMP_AURORA"
rm -f "$TMP_AURORA"

echo "==> Installing F-Droid..."
TMP_FDROID="$(mktemp /tmp/fdroid_XXXX.apk)"
curl -fsSL "https://f-droid.org/F-Droid.apk" -o "$TMP_FDROID"
adb -s "$SERIAL" install -r "$TMP_FDROID"
rm -f "$TMP_FDROID"

echo ""
echo "Done! Open Aurora Store inside CloudDroid to sign in (or use Anonymous) and install Play Store apps."
echo "Note: For full native Google Play Services (GMS), switch REDROID_IMAGE in .env to a MindTheGapps/LiteGapps ReDroid build."