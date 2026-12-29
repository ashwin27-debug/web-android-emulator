#!/usr/bin/env bash
set -euo pipefail

# CloudDroid setup for Oracle Cloud Always Free Ampere A1 (Ubuntu ARM64: 2 OCPU / 12 GB RAM)
echo "==> Installing prerequisites & binder kernel modules..."
sudo apt-get update -y
sudo apt-get install -y ca-certificates curl git openssl adb "linux-modules-extra-$(uname -r)" || \
  sudo apt-get install -y ca-certificates curl git openssl adb linux-modules-extra-oracle || true

sudo modprobe binder_linux devices="binder,hwbinder,vndbinder" 2>/dev/null || true
sudo modprobe ashmem_linux 2>/dev/null || echo "Note: ashmem_linux not present (OK on modern kernels with use_memfd=1)."

if [ ! -e /dev/binder ] && [ ! -e /dev/binderfs/binder-control ]; then
  echo "[!] binder kernel module is missing on kernel $(uname -r)."
  echo "    Try: sudo apt-get install -y linux-image-oracle linux-modules-extra-oracle && sudo reboot"
  echo "    Or mount binderfs if compiled into kernel: sudo mkdir -p /dev/binderfs && sudo mount -t binder binder /dev/binderfs"
  exit 1
fi

# Persist binder module across reboots
echo 'binder_linux' | sudo tee /etc/modules-load.d/redroid.conf >/dev/null
echo 'options binder_linux devices="binder,hwbinder,vndbinder"' | sudo tee /etc/modprobe.d/redroid.conf >/dev/null

if ! command -v docker >/dev/null 2>&1; then
  echo "==> Installing Docker..."
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER" || true
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if [ ! -f .env ]; then
  TOKEN="$(openssl rand -hex 24)"
  sed "s/CHANGE_ME_TO_A_LONG_RANDOM_TOKEN/${TOKEN}/" .env.example > .env
  echo "==> Created .env with generated BRIDGE_TOKEN (save this!):"
  echo "    BRIDGE_TOKEN=${TOKEN}"
else
  echo "==> Using existing .env (BRIDGE_TOKEN is saved in $SCRIPT_DIR/.env)"
fi

echo "==> Starting ReDroid (Android 13 ARM64) + CloudDroid Bridge + Cloudflare Tunnel..."
sudo docker compose up -d --build

echo "==> Waiting for Cloudflare Quick Tunnel URL (up to 45s)..."
TUNNEL_URL=""
for _ in $(seq 1 15); do
  TUNNEL_URL="$(sudo docker compose logs cloudflared 2>/dev/null | grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' | tail -n 1 || true)"
  if [ -n "$TUNNEL_URL" ]; then
    break
  fi
  sleep 3
done

echo ""
if [ -n "$TUNNEL_URL" ]; then
  echo "============================================================"
  echo "  BACKEND URL : $TUNNEL_URL"
  echo "  TOKEN FILE  : $SCRIPT_DIR/.env"
  echo "============================================================"
else
  echo "Tunnel still starting — check URL with:"
  echo "  sudo docker compose -f $SCRIPT_DIR/docker-compose.yml logs cloudflared"
fi
echo ""
echo "Next steps:"
echo "  1. Wait ~30s for Android 13 to finish first boot."
echo "  2. Install Aurora Store + F-Droid (for real Play Store apps like Instagram):"
echo "     bash $SCRIPT_DIR/setup-playstore.sh 127.0.0.1:5555"
echo "  3. Open https://ashwin27-debug.github.io/web-android-emulator/"
echo "     Go to Menu -> Connect, paste BACKEND URL + BRIDGE_TOKEN, and click Connect!"
echo "Security: ADB port 5555 is bound to 127.0.0.1 only."