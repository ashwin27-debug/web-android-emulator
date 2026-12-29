#!/usr/bin/env bash
set -euo pipefail

# Lightweight Android Emulator installer for GitHub Codespaces (free tier).
# Pass --playstore for Google's official Play Store system image (uses more RAM).
USE_PLAYSTORE=false
if [ "${1:-}" = "--playstore" ]; then
  USE_PLAYSTORE=true
fi

SDK_ROOT="${ANDROID_HOME:-$HOME/android-sdk}"
CMDLINE_URL="https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip"
if [ "$USE_PLAYSTORE" = true ]; then
  SYS_IMAGE="system-images;android-33;google_apis_playstore;x86_64"
else
  SYS_IMAGE="system-images;android-33;google_apis;x86_64"
fi

if [ ! -e /dev/kvm ]; then
  echo "[!] /dev/kvm is not available in this Codespace."
  echo "    Use Oracle Always Free ARM64 + ReDroid (deploy/oracle-arm/setup-oracle.sh)."
  exit 1
fi

sudo apt-get update -y
sudo apt-get install -y openjdk-17-jdk unzip curl adb libpulse0 libgl1 libxcomposite1 libxi6 libxrender1 libxtst6 libnss3

mkdir -p "$SDK_ROOT/cmdline-tools"
if [ ! -d "$SDK_ROOT/cmdline-tools/latest" ]; then
  curl -fsSL "$CMDLINE_URL" -o /tmp/cmdline-tools.zip
  unzip -q /tmp/cmdline-tools.zip -d /tmp/cmdline-extract
  mv /tmp/cmdline-extract/cmdline-tools "$SDK_ROOT/cmdline-tools/latest"
  rm -rf /tmp/cmdline-tools.zip /tmp/cmdline-extract
fi

export PATH="$SDK_ROOT/cmdline-tools/latest/bin:$SDK_ROOT/platform-tools:$SDK_ROOT/emulator:$PATH"
yes | sdkmanager --licenses >/dev/null || true
sdkmanager "platform-tools" "emulator" "platforms;android-33" "$SYS_IMAGE"

if ! avdmanager list avd | grep -q "clouddroid"; then
  echo "no" | avdmanager create avd -n clouddroid -k "$SYS_IMAGE" -d pixel_6 --force
fi

echo ""
echo "==> Ready ($SYS_IMAGE)! Start lightweight headless emulator:"
echo "    $SDK_ROOT/emulator/emulator -avd clouddroid -no-window -no-audio -memory 2048 -cores 2 -gpu swiftshader_indirect -no-boot-anim &"
echo "    python3 backend/server.py --host 0.0.0.0 --port 8080"