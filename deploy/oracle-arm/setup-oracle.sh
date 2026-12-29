#!/usr/bin/env bash
set -euo pipefail

# CloudDroid setup for Oracle Cloud Always Free Ampere A1 (Ubuntu ARM64: 2 OCPU / 12 GB RAM)
echo "==> Installing prerequisites & binder kernel modules..."
sudo apt-get update -y
sudo apt-get install -y ca-certificates curl openssl "linux-modules-extra-$(uname -r)" || true

sudo modprobe binder_linux devices="binder,hwbinder,vndbinder"
sudo modprobe ashmem_linux 2>/dev/null || echo "Note: ashmem_linux not present (OK on modern kernels with use_memfd=1)."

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
  echo "==> Created .env with generated BRIDGE_TOKEN (keep it private!):"
  echo "    BRIDGE_TOKEN=${TOKEN}"
fi

echo "==> Starting ReDroid + CloudDroid Bridge + Cloudflare Quick Tunnel..."
sudo docker compose up -d --build

echo ""
echo "==> Waiting for Cloudflare Quick Tunnel URL..."
sleep 6
sudo docker compose logs cloudflared | grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' | tail -n 1 || \
  echo "Run: sudo docker compose logs cloudflared"
echo ""
echo "Done! Open the printed https://...trycloudflare.com URL and paste BRIDGE_TOKEN from $SCRIPT_DIR/.env."
echo "Note: ADB port 5555 is bound to 127.0.0.1 only for security."