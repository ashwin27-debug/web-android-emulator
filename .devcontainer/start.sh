#!/usr/bin/env bash
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${PORT:-8080}"
USE_TUNNEL=false
if [ "${1:-}" = "--tunnel" ]; then
  USE_TUNNEL=true
fi

echo "============================================================"
echo "  CloudDroid Codespaces Diagnostics"
echo "============================================================"
HAS_KVM=false
HAS_BINDER=false
[ -e /dev/kvm ] && HAS_KVM=true
{ [ -e /dev/binder ] || [ -e /dev/binderfs/binder-control ]; } && HAS_BINDER=true

echo "  CPUs       : $(nproc)"
echo "  RAM        : $(free -h | awk '/Mem:/ {print $2}')"
echo "  /dev/kvm   : $HAS_KVM"
echo "  /dev/binder: $HAS_BINDER"
echo "============================================================"

if ! command -v adb >/dev/null 2>&1; then
  sudo apt-get update && sudo apt-get install -y adb curl openssl
fi

if [ "$HAS_BINDER" = true ] && command -v docker >/dev/null 2>&1; then
  echo "==> Binder detected! Starting ReDroid (Android 13) container..."
  docker compose -f "$REPO_ROOT/deploy/local/docker-compose.yml" up -d
  echo "==> Waiting for ReDroid ADB..."
  for _ in $(seq 1 15); do
    adb connect 127.0.0.1:5555 >/dev/null 2>&1 || true
    if adb devices | grep -q "127.0.0.1:5555.*device"; then
      echo "    [OK] ReDroid Android 13 is online!"
      break
    fi
    sleep 2
  done
elif [ "$HAS_KVM" = true ]; then
  echo "==> /dev/kvm is available!"
  if [ -d "$HOME/android-sdk/emulator" ] && "$HOME/android-sdk/cmdline-tools/latest/bin/avdmanager" list avd 2>/dev/null | grep -q "clouddroid"; then
    echo "==> Launching headless Android Emulator (AVD: clouddroid)..."
    nohup "$HOME/android-sdk/emulator/emulator" -avd clouddroid -no-window -no-audio -memory 2048 -cores 2 -gpu swiftshader_indirect -no-boot-anim >/tmp/emulator.log 2>&1 &
  else
    echo "    To install official Google Play Store Android 13 AVD here, run:"
    echo "      bash .devcontainer/setup-android-emulator.sh --playstore"
  fi
else
  echo "[!] Note: This Codespace runner does NOT expose /dev/kvm or /dev/binder."
  echo "    - CloudDroid Bridge still runs here (connect any remote/Tailscale ADB device, or use UI Preview)."
  echo "    - For a real 24/7 Android OS on free tier, use Oracle Always Free ARM64:"
  echo "      sudo bash deploy/oracle-arm/setup-oracle.sh"
fi

if [ "$USE_TUNNEL" = true ]; then
  if [ -z "${BRIDGE_TOKEN:-}" ]; then
    export BRIDGE_TOKEN="$(openssl rand -hex 24)"
    echo ""
    echo "==> Generated BRIDGE_TOKEN (save this to paste in GitHub Pages!):"
    echo "    BRIDGE_TOKEN=${BRIDGE_TOKEN}"
  fi
  if ! command -v cloudflared >/dev/null 2>&1; then
    echo "==> Installing cloudflared (free tunnel CLI)..."
    curl -fsSL https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /tmp/cloudflared
    chmod +x /tmp/cloudflared
    sudo mv /tmp/cloudflared /usr/local/bin/cloudflared
  fi
  echo "==> Starting Cloudflare Quick Tunnel to http://127.0.0.1:${PORT}..."
  nohup cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:${PORT}" >/tmp/cf.log 2>&1 &
  for _ in $(seq 1 15); do
    URL="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' /tmp/cf.log 2>/dev/null | tail -n 1 || true)"
    if [ -n "$URL" ]; then
      echo ""
      echo "============================================================"
      echo "  BACKEND URL : $URL"
      echo "  Paste into https://ashwin27-debug.github.io/web-android-emulator/"
      echo "  (Menu -> Connect -> Backend URL + BRIDGE_TOKEN)"
      echo "============================================================"
      break
    fi
    sleep 2
  done
elif [ -n "${CODESPACE_NAME:-}" ]; then
  echo ""
  echo "==> Open the forwarded port 8080 URL directly (Ports tab in VS Code):"
  echo "    https://${CODESPACE_NAME}-${PORT}.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
fi

echo ""
echo "==> Starting CloudDroid Bridge on http://0.0.0.0:${PORT} ..."
exec python3 "$REPO_ROOT/backend/server.py" --host 0.0.0.0 --port "$PORT"