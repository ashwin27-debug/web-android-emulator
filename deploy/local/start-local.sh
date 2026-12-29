#!/usr/bin/env bash
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PORT="${PORT:-8080}"

echo "==> Starting CloudDroid Bridge on http://127.0.0.1:${PORT}"
exec python3 "$REPO_ROOT/backend/server.py" --host 127.0.0.1 --port "$PORT"