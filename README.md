# CloudDroid — 100% Free-Tier Web-Based Android Emulator

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/ashwin27-debug/web-android-emulator?quickstart=1)

Run a web-based Android emulator studio **100% in your browser on free tiers** — no local installs and no Google Drive required.

- **Web Frontend (GitHub Pages — Free):** `https://ashwin27-debug.github.io/web-android-emulator/`
- **Cloud Backend (GitHub Codespaces — Free monthly quota, no credit card):** Click **Open in GitHub Codespaces** above, then run `bash .devcontainer/start.sh` (or `bash .devcontainer/setup-android-emulator.sh` when `/dev/kvm` is available).
- **24/7 Cloud Backend (Oracle Cloud Always Free ARM64):** `sudo bash deploy/oracle-arm/setup-oracle.sh` (ReDroid + Bridge + free Cloudflare Tunnel).
- **Local PC Backend (Optional):** `.\deploy\local\start-local.ps1 -Tunnel`

## What's Included

- **`web/`** — Zero-build static frontend (dark studio IDE UI, portrait/landscape phone bezel, touch/swipe ripple input, hardware buttons, Screencap PNG universal stream + WebCodecs H.264 decoder, drag-and-drop APK installer, live Logcat viewer, Device Info, and an honest **Interactive Preview Mode** when no ADB device is attached yet).
- **`backend/server.py`** — Zero-dependency Python 3.10+ asyncio HTTP + RFC 6455 WebSocket ADB bridge (safe exec-args subprocesses, optional `BRIDGE_TOKEN` auth, guarded remote shell disabled by default).
- **`.github/workflows/deploy-pages.yml`** — Auto-deploys `web/` to GitHub Pages on push to `main`.
- **`.devcontainer/`** — Turnkey GitHub Codespaces configuration + optional headless Android Emulator installer.
- **`deploy/oracle-arm/`** — ReDroid (Android 13 ARM64) + Bridge + Cloudflare Quick Tunnel Docker Compose stack.
- **`vercel.json` / `netlify.toml` / `wrangler.toml`** — Optional 1-click free hosting configs for alternative static hosts.

## Do I Need Google Drive?

No. GitHub stores the code, deploys the web UI via GitHub Pages, and runs the cloud backend via GitHub Codespaces. (If you later want to store large APKs over 100 MB, GitHub Releases or Cloudflare R2 free tier can be added.)

## Security Defaults

- ADB port `5555` is bound to `127.0.0.1` only in every `docker-compose.yml`.
- All API & WebSocket endpoints require `BRIDGE_TOKEN` whenever configured.
- `POST /api/shell` is **disabled by default** and refuses to run unless both `ENABLE_SHELL=true` and `BRIDGE_TOKEN` are set.
- Browser stores tokens in `sessionStorage` only (cleared when tab closes).