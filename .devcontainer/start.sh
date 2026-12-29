#!/usr/bin/env bash
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> Checking hardware virtualization (/dev/kvm)..."
if [ -e /dev/kvm ]; then
  echo "    /dev/kvm is available."
else
  echo "    /dev/kvm not exposed on this VM; software/container Android or remote ADB still works."
fi

if ! command -v adb >/dev/null 2>&1; then
  sudo apt-get update && sudo apt-get install -y adb
fi

if command -v docker >/dev/null 2>&1 && [ -e /dev/binderfs/binder-control -o -e /dev/binder ]; then
  echo "==> Binder detected; starting ReDroid container..."
  docker compose -f "$REPO_ROOT/deploy/local/docker-compose.yml" up -d
else
  echo "==> Binder kernel module not loaded in Codespace container."
  echo "    Starting CloudDroid Bridge (connect any remote/Wi-Fi ADB device or use Preview Mode)."
fi

exec python3 "$REPO_ROOT/backend/server.py" --host 0.0.0.0 --port "${PORT:-8080}"