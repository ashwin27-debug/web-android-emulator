#!/usr/bin/env python3
"""
CloudDroid Bridge Server
Zero-dependency Python 3.10+ asyncio HTTP + RFC 6455 WebSocket server
that bridges any ADB-reachable Android device (ReDroid, Android Emulator,
Cuttlefish, or USB/Wi-Fi phone) to a static web frontend.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import shutil
import struct
import sys
import tempfile
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

WS_MAGIC = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
FRAME_TYPE_PNG = 0x01
FRAME_TYPE_H264 = 0x02

PKG_RE = re.compile(r"^[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)+$")
ADDR_RE = re.compile(r"^[a-zA-Z0-9._-]+(?::\d{1,5})?$")
SERIAL_RE = re.compile(r"^[a-zA-Z0-9._:-]+$")
LOGCAT_LEVEL_RE = re.compile(r"\s([VDIWEFA])/")

KEYCODES: dict[str, int] = {
    "HOME": 3, "BACK": 4, "CALL": 5, "ENDCALL": 6,
    "DPAD_UP": 19, "DPAD_DOWN": 20, "DPAD_LEFT": 21, "DPAD_RIGHT": 22, "DPAD_CENTER": 23,
    "VOLUME_UP": 24, "VOLUME_DOWN": 25, "POWER": 26, "CAMERA": 27, "CLEAR": 28,
    "TAB": 61, "SPACE": 62, "ENTER": 66, "DEL": 67, "BACKSPACE": 67,
    "MENU": 82, "SEARCH": 84, "PLAY_PAUSE": 85, "ESCAPE": 111, "FORWARD_DEL": 112,
    "SCREENSHOT": 120, "MOVE_HOME": 122, "MOVE_END": 123, "MUTE": 164,
    "APP_SWITCH": 187, "RECENTS": 187, "SLEEP": 223, "WAKEUP": 224,
    "CUT": 277, "COPY": 278, "PASTE": 279,
}

EXTRA_MIME = {
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
}


def find_adb(explicit: str | None = None) -> str | None:
    if explicit:
        found = shutil.which(explicit)
        if found:
            return found
        if Path(explicit).is_file():
            return explicit
    found = shutil.which("adb")
    if found:
        return found
    candidates: list[Path] = []
    local_app = os.environ.get("LOCALAPPDATA")
    if local_app:
        candidates.append(Path(local_app) / "Android" / "Sdk" / "platform-tools" / "adb.exe")
    for env_key in ("ANDROID_HOME", "ANDROID_SDK_ROOT"):
        root = os.environ.get(env_key)
        if root:
            candidates.append(Path(root) / "platform-tools" / ("adb.exe" if os.name == "nt" else "adb"))
    home = Path.home()
    candidates.extend([
        home / "Android" / "Sdk" / "platform-tools" / ("adb.exe" if os.name == "nt" else "adb"),
        home / "Library" / "Android" / "sdk" / "platform-tools" / "adb",
        Path("/usr/bin/adb"),
        Path("/opt/android-sdk/platform-tools/adb"),
    ])
    for path in candidates:
        if path.is_file():
            return str(path)
    return None


def sh_single_quote(value: str) -> str:
    return "'" + value.replace("'", "'\"'\"'") + "'"


def encode_android_text(value: str) -> str:
    return sh_single_quote(value.replace(" ", "%s"))


def ws_encode_frame(payload: bytes, opcode: int = 0x1) -> bytes:
    header = bytearray([0x80 | (opcode & 0x0F)])
    length = len(payload)
    if length < 126:
        header.append(length)
    elif length < 65536:
        header.append(126)
        header.extend(struct.pack("!H", length))
    else:
        header.append(127)
        header.extend(struct.pack("!Q", length))
    return bytes(header) + payload


class WebSocketConn:
    def __init__(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        self.reader = reader
        self.writer = writer
        self._write_lock = asyncio.Lock()
        self.closed = False

    async def send_text(self, text: str) -> None:
        await self._send_raw(text.encode("utf-8"), opcode=0x1)

    async def send_json(self, obj: dict[str, Any]) -> None:
        await self.send_text(json.dumps(obj, separators=(",", ":")))

    async def send_binary(self, data: bytes) -> None:
        await self._send_raw(data, opcode=0x2)

    async def _send_raw(self, payload: bytes, opcode: int) -> None:
        if self.closed:
            return
        frame = ws_encode_frame(payload, opcode)
        async with self._write_lock:
            if self.closed:
                return
            try:
                self.writer.write(frame)
                await self.writer.drain()
            except (ConnectionError, OSError):
                self.closed = True

    async def close(self, code: int = 1000) -> None:
        if self.closed:
            return
        self.closed = True
        try:
            async with self._write_lock:
                self.writer.write(ws_encode_frame(struct.pack("!H", code), opcode=0x8))
                await self.writer.drain()
        except Exception:
            pass
        try:
            self.writer.close()
            await self.writer.wait_closed()
        except Exception:
            pass

    async def recv(self) -> tuple[int, bytes] | None:
        fragments: list[bytes] = []
        frag_opcode = 0
        max_msg = 4 * 1024 * 1024
        while not self.closed:
            try:
                head = await self.reader.readexactly(2)
            except (asyncio.IncompleteReadError, ConnectionError, OSError):
                self.closed = True
                return None
            b0, b1 = head[0], head[1]
            fin = bool(b0 & 0x80)
            opcode = b0 & 0x0F
            masked = bool(b1 & 0x80)
            length = b1 & 0x7F
            try:
                if length == 126:
                    length = struct.unpack("!H", await self.reader.readexactly(2))[0]
                elif length == 127:
                    length = struct.unpack("!Q", await self.reader.readexactly(8))[0]
                if length > max_msg:
                    await self.close(1009)
                    return None
                mask = await self.reader.readexactly(4) if masked else b""
                payload = await self.reader.readexactly(length) if length else b""
            except (asyncio.IncompleteReadError, ConnectionError, OSError):
                self.closed = True
                return None
            if masked and payload:
                payload = bytes(b ^ mask[i & 3] for i, b in enumerate(payload))
            if opcode == 0x8:
                await self.close(1000)
                return None
            if opcode == 0x9:
                await self._send_raw(payload, opcode=0xA)
                continue
            if opcode == 0xA:
                continue
            if opcode == 0x0:
                fragments.append(payload)
                if sum(len(f) for f in fragments) > max_msg:
                    await self.close(1009)
                    return None
                if fin:
                    return frag_opcode, b"".join(fragments)
            elif fin:
                return opcode, payload
            else:
                frag_opcode = opcode
                fragments = [payload]
        return None

class AdbManager:
    """Async ADB helper wrapping safe exec-args subprocesses (never shell=True)."""

    def __init__(self, adb_path: str | None, default_serial: str | None = None) -> None:
        self.adb_path = adb_path
        self.selected_serial: str | None = default_serial
        self._dim_cache: dict[str, tuple[int, int, float]] = {}

    @property
    def available(self) -> bool:
        return bool(self.adb_path)

    async def run(
        self,
        args: list[str],
        serial: str | None = None,
        timeout: float = 15.0,
        binary: bool = False,
    ) -> tuple[int, bytes | str, str]:
        if not self.adb_path:
            return 127, b"" if binary else "", "adb binary not found"
        cmd = [self.adb_path]
        if serial:
            cmd.extend(["-s", serial])
        cmd.extend(args)
        proc = None
        try:
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=timeout)
            err = stderr.decode("utf-8", errors="replace").strip()
            if binary:
                return proc.returncode or 0, stdout, err
            return proc.returncode or 0, stdout.decode("utf-8", errors="replace").strip(), err
        except asyncio.TimeoutError:
            if proc is not None:
                try:
                    proc.kill()
                except Exception:
                    pass
            return 124, b"" if binary else "", f"adb command timed out after {timeout:.0f}s"
        except Exception as exc:
            return 1, b"" if binary else "", str(exc)

    async def list_devices(self) -> list[dict[str, str]]:
        code, out, _ = await self.run(["devices", "-l"], timeout=8.0)
        if code != 0 or not isinstance(out, str):
            return []
        devices: list[dict[str, str]] = []
        for line in out.splitlines()[1:]:
            line = line.strip()
            if not line or line.startswith("*"):
                continue
            parts = line.split()
            if len(parts) < 2:
                continue
            info: dict[str, str] = {"serial": parts[0], "state": parts[1]}
            for token in parts[2:]:
                if ":" in token:
                    k, v = token.split(":", 1)
                    info[k] = v
            devices.append(info)
        online = [d["serial"] for d in devices if d["state"] == "device"]
        if online and (not self.selected_serial or self.selected_serial not in online):
            self.selected_serial = online[0]
        return devices

    async def resolve_serial(self, requested: str | None = None) -> str | None:
        if requested and SERIAL_RE.match(requested):
            return requested
        devices = await self.list_devices()
        online = [d["serial"] for d in devices if d["state"] == "device"]
        if self.selected_serial in online:
            return self.selected_serial
        if online:
            self.selected_serial = online[0]
            return online[0]
        return None

    async def connect(self, address: str) -> dict[str, Any]:
        address = address.strip()
        if not ADDR_RE.match(address):
            return {"ok": False, "error": "Invalid address format (use host:port)"}
        target = address if ":" in address else f"{address}:5555"
        code, out, err = await self.run(["connect", target], timeout=12.0)
        msg = out if isinstance(out, str) else ""
        ok = code == 0 and ("connected" in msg.lower() or "already connected" in msg.lower())
        if ok:
            self.selected_serial = target
        return {"ok": ok, "output": msg or err, "address": target}

    async def disconnect(self, address: str) -> dict[str, Any]:
        address = address.strip()
        if not ADDR_RE.match(address):
            return {"ok": False, "error": "Invalid address format"}
        code, out, err = await self.run(["disconnect", address], timeout=10.0)
        return {"ok": code == 0, "output": (out if isinstance(out, str) else "") or err}

    async def get_display_size(self, serial: str, force: bool = False) -> tuple[int, int]:
        cached = self._dim_cache.get(serial)
        now = time.monotonic()
        if cached and not force and (now - cached[2]) < 3.0:
            return cached[0], cached[1]
        _, out, _ = await self.run(["shell", "wm", "size"], serial=serial, timeout=5.0)
        w, h = 720, 1280
        if isinstance(out, str):
            matches = re.findall(r"(Override|Physical)\s+size:\s*(\d+)x(\d+)", out)
            if matches:
                chosen = matches[-1]
                w, h = int(chosen[1]), int(chosen[2])
        self._dim_cache[serial] = (w, h, now)
        return w, h

    async def get_device_info(self, serial: str) -> dict[str, Any]:
        async def prop(name: str) -> str:
            _, out, _ = await self.run(["shell", "getprop", name], serial=serial, timeout=5.0)
            return out.strip() if isinstance(out, str) else ""

        results = await asyncio.gather(
            self.get_display_size(serial, force=True),
            prop("ro.product.manufacturer"),
            prop("ro.product.model"),
            prop("ro.build.version.release"),
            prop("ro.build.version.sdk"),
            prop("ro.product.cpu.abi"),
            self.run(["shell", "dumpsys", "battery"], serial=serial, timeout=5.0),
            self.run(["shell", "wm", "density"], serial=serial, timeout=5.0),
            self.run(["shell", "settings", "get", "system", "user_rotation"], serial=serial, timeout=5.0),
        )
        (w, h), maker, model, release, sdk, abi, batt_res, dens_res, rot_res = results
        batt_text = batt_res[1] if isinstance(batt_res[1], str) else ""
        m_lvl = re.search(r"level:\s*(\d+)", batt_text)
        m_dens = re.search(r"(\d+)", dens_res[1] if isinstance(dens_res[1], str) else "")
        rot_str = rot_res[1].strip() if isinstance(rot_res[1], str) else "0"
        return {
            "serial": serial,
            "manufacturer": maker or "Android",
            "model": model or "Device",
            "android_version": release or "?",
            "sdk": sdk or "?",
            "abi": abi or "?",
            "width": w,
            "height": h,
            "density": int(m_dens.group(1)) if m_dens else None,
            "battery": int(m_lvl.group(1)) if m_lvl else None,
            "rotation": int(rot_str) if rot_str.isdigit() else 0,
        }

    async def tap(self, serial: str, x: int, y: int) -> bool:
        x = max(0, min(10000, int(x)))
        y = max(0, min(10000, int(y)))
        code, _, _ = await self.run(["shell", "input", "tap", str(x), str(y)], serial=serial, timeout=5.0)
        return code == 0

    async def swipe(self, serial: str, x1: int, y1: int, x2: int, y2: int, duration_ms: int = 200) -> bool:
        x1, y1 = max(0, min(10000, int(x1))), max(0, min(10000, int(y1)))
        x2, y2 = max(0, min(10000, int(x2))), max(0, min(10000, int(y2)))
        dur = max(30, min(5000, int(duration_ms)))
        code, _, _ = await self.run(
            ["shell", "input", "swipe", str(x1), str(y1), str(x2), str(y2), str(dur)],
            serial=serial, timeout=8.0,
        )
        return code == 0

    async def keyevent(self, serial: str, key: str | int) -> bool:
        if isinstance(key, str):
            upper = key.strip().upper()
            if upper in KEYCODES:
                code_num = KEYCODES[upper]
            elif upper.isdigit():
                code_num = int(upper)
            else:
                return False
        else:
            code_num = int(key)
        if not (0 <= code_num <= 400):
            return False
        code, _, _ = await self.run(["shell", "input", "keyevent", str(code_num)], serial=serial, timeout=5.0)
        return code == 0

    async def input_text(self, serial: str, text: str) -> bool:
        if not text:
            return True
        safe = "".join(ch for ch in text[:500] if 32 <= ord(ch) <= 126)
        if not safe:
            return False
        code, _, _ = await self.run(["shell", "input", "text", encode_android_text(safe)], serial=serial, timeout=6.0)
        return code == 0

    async def rotate(self, serial: str, value: int | None = None) -> dict[str, Any]:
        await self.run(["shell", "settings", "put", "system", "accelerometer_rotation", "0"], serial=serial, timeout=5.0)
        if value is None:
            _, cur, _ = await self.run(["shell", "settings", "get", "system", "user_rotation"], serial=serial, timeout=5.0)
            cur_int = int(cur.strip()) if isinstance(cur, str) and cur.strip().isdigit() else 0
            next_rot = (cur_int + 1) % 4
        else:
            next_rot = int(value) % 4
        code, _, err = await self.run(["shell", "settings", "put", "system", "user_rotation", str(next_rot)], serial=serial, timeout=5.0)
        self._dim_cache.pop(serial, None)
        return {"ok": code == 0, "rotation": next_rot, "error": err}

    async def open_url(self, serial: str, url: str) -> dict[str, Any]:
        url = url.strip()
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            return {"ok": False, "error": "Only http:// and https:// URLs are allowed"}
        code, out, err = await self.run(
            ["shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", sh_single_quote(url)],
            serial=serial, timeout=8.0,
        )
        return {"ok": code == 0, "output": (out if isinstance(out, str) else "") or err}

    async def list_packages(self, serial: str) -> list[str]:
        code, out, _ = await self.run(["shell", "pm", "list", "packages", "-3"], serial=serial, timeout=10.0)
        if code != 0 or not isinstance(out, str):
            return []
        pkgs = [line.removeprefix("package:").strip() for line in out.splitlines() if line.startswith("package:")]
        return sorted(p for p in pkgs if PKG_RE.match(p))

    async def launch_package(self, serial: str, pkg: str) -> dict[str, Any]:
        if not PKG_RE.match(pkg):
            return {"ok": False, "error": "Invalid package name"}
        code, out, err = await self.run(
            ["shell", "monkey", "-p", pkg, "-c", "android.intent.category.LAUNCHER", "1"],
            serial=serial, timeout=10.0,
        )
        return {"ok": code == 0, "output": (out if isinstance(out, str) else "") or err}

    async def uninstall_package(self, serial: str, pkg: str) -> dict[str, Any]:
        if not PKG_RE.match(pkg):
            return {"ok": False, "error": "Invalid package name"}
        code, out, err = await self.run(["uninstall", pkg], serial=serial, timeout=30.0)
        msg = out if isinstance(out, str) else ""
        return {"ok": code == 0 and "success" in msg.lower(), "output": msg or err}

    async def install_apk(self, serial: str, apk_path: Path) -> dict[str, Any]:
        code, out, err = await self.run(["install", "-r", "-t", str(apk_path)], serial=serial, timeout=180.0)
        msg = out if isinstance(out, str) else ""
        return {"ok": code == 0 and "success" in msg.lower(), "output": msg or err}

    async def screencap_png(self, serial: str) -> bytes | None:
        code, data, _ = await self.run(["exec-out", "screencap", "-p"], serial=serial, timeout=10.0, binary=True)
        if code != 0 or not isinstance(data, (bytes, bytearray)):
            return None
        raw = bytes(data)
        return raw if raw.startswith(b"\x89PNG") else None

    async def set_display(self, serial: str, width: int | None = None, height: int | None = None, density: int | None = None, reset: bool = False) -> dict[str, Any]:
        if reset:
            c1, _, e1 = await self.run(["shell", "wm", "size", "reset"], serial=serial, timeout=5.0)
            c2, _, e2 = await self.run(["shell", "wm", "density", "reset"], serial=serial, timeout=5.0)
            ok, err = (c1 == 0 and c2 == 0), (e1 or e2)
        else:
            ok, err = True, ""
            if width and height:
                cw = max(320, min(2560, int(width)))
                ch = max(320, min(2560, int(height)))
                c1, _, e1 = await self.run(["shell", "wm", "size", f"{cw}x{ch}"], serial=serial, timeout=5.0)
                ok = ok and (c1 == 0)
                err = err or e1
            if density:
                cd = max(120, min(640, int(density)))
                c2, _, e2 = await self.run(["shell", "wm", "density", str(cd)], serial=serial, timeout=5.0)
                ok = ok and (c2 == 0)
                err = err or e2
        self._dim_cache.pop(serial, None)
        w, h = await self.get_display_size(serial, force=True)
        return {"ok": ok, "width": w, "height": h, "error": err}

    async def set_lite_mode(self, serial: str, enabled: bool) -> dict[str, Any]:
        if enabled:
            c1, _, e1 = await self.run(["shell", "wm", "size", "540x960"], serial=serial, timeout=5.0)
            c2, _, e2 = await self.run(["shell", "wm", "density", "240"], serial=serial, timeout=5.0)
        else:
            c1, _, e1 = await self.run(["shell", "wm", "size", "reset"], serial=serial, timeout=5.0)
            c2, _, e2 = await self.run(["shell", "wm", "density", "reset"], serial=serial, timeout=5.0)
        self._dim_cache.pop(serial, None)
        w, h = await self.get_display_size(serial, force=True)
        return {"ok": c1 == 0 and c2 == 0, "lite": enabled, "width": w, "height": h, "error": e1 or e2}

    async def store_status(self, serial: str) -> dict[str, Any]:
        _, all_pkgs, _ = await self.run(["shell", "pm", "list", "packages"], serial=serial, timeout=10.0)
        pkg_set = {
            line.removeprefix("package:").strip()
            for line in (all_pkgs if isinstance(all_pkgs, str) else "").splitlines()
            if line.startswith("package:")
        }
        gsf_id = ""
        if "com.google.android.gms" in pkg_set:
            _, out, _ = await self.run(
                ["shell", "sqlite3", "/data/data/com.google.android.gsf/databases/gservices.db",
                 sh_single_quote("select value from main where name = 'android_id';")],
                serial=serial, timeout=5.0,
            )
            if isinstance(out, str) and out.strip().isdigit():
                gsf_id = out.strip()
        return {
            "play_store": "com.android.vending" in pkg_set,
            "play_services": "com.google.android.gms" in pkg_set,
            "aurora_store": "com.aurora.store" in pkg_set,
            "fdroid": "org.fdroid.fdroid" in pkg_set,
            "gsf_android_id": gsf_id,
        }

    async def store_open(self, serial: str, target: str = "auto", query: str = "") -> dict[str, Any]:
        q = query.strip()
        if q:
            if PKG_RE.match(q):
                uri = f"market://details?id={q}"
            else:
                uri = f"market://search?q={urllib.parse.quote(q)}"
            code, out, err = await self.run(
                ["shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", sh_single_quote(uri)],
                serial=serial, timeout=8.0,
            )
            return {"ok": code == 0, "uri": uri, "output": (out if isinstance(out, str) else "") or err}
        st = await self.store_status(serial)
        pkg_map = {
            "play": "com.android.vending",
            "aurora": "com.aurora.store",
            "fdroid": "org.fdroid.fdroid",
        }
        if target in pkg_map:
            return await self.launch_package(serial, pkg_map[target])
        for cand in ("com.android.vending", "com.aurora.store", "org.fdroid.fdroid"):
            key = {"com.android.vending": "play_store", "com.aurora.store": "aurora_store", "org.fdroid.fdroid": "fdroid"}[cand]
            if st.get(key):
                return await self.launch_package(serial, cand)
        return {"ok": False, "error": "No store app installed yet. Click Install Aurora Store or use a GApps ReDroid image."}

    async def store_install_official(self, serial: str, kind: str) -> dict[str, Any]:
        kind = kind.strip().lower()
        if kind not in ("aurora", "fdroid"):
            return {"ok": False, "error": "Only official 'aurora' or 'fdroid' installers are allowed"}

        def download() -> tuple[Path, str]:
            if kind == "fdroid":
                apk_url = "https://f-droid.org/F-Droid.apk"
                label = "F-Droid.apk"
            else:
                api_url = "https://f-droid.org/api/v1/packages/com.aurora.store"
                req = urllib.request.Request(api_url, headers={"User-Agent": "CloudDroid/1.0"})
                with urllib.request.urlopen(req, timeout=20) as r:
                    meta = json.loads(r.read().decode("utf-8"))
                ver = int(meta["suggestedVersionCode"])
                apk_url = f"https://f-droid.org/repo/com.aurora.store_{ver}.apk"
                label = f"com.aurora.store_{ver}.apk"
            req = urllib.request.Request(apk_url, headers={"User-Agent": "CloudDroid/1.0"})
            tmp = Path(tempfile.gettempdir()) / f"clouddroid_{kind}_{secrets.token_hex(6)}.apk"
            with urllib.request.urlopen(req, timeout=90) as r:
                data = r.read(120 * 1024 * 1024)
            if not data.startswith(b"PK\x03\x04"):
                raise RuntimeError("Downloaded file is not a valid APK")
            tmp.write_bytes(data)
            return tmp, label

        tmp_path = None
        try:
            tmp_path, label = await asyncio.to_thread(download)
            res = await self.install_apk(serial, tmp_path)
            res["filename"] = label
            res["store"] = kind
            return res
        except Exception as exc:
            return {"ok": False, "error": f"Store install failed: {exc}"}
        finally:
            if tmp_path is not None:
                try:
                    tmp_path.unlink(missing_ok=True)
                except Exception:
                    pass


class BridgeServer:
    """Async HTTP + WebSocket bridge serving API, live Android streams, and static UI."""

    def __init__(
        self,
        host: str,
        port: int,
        web_dir: Path,
        adb: AdbManager,
        token: str | None = None,
        cors_origin: str = "*",
        enable_shell: bool = False,
        max_apk_mb: int = 250,
        default_fps: int = 8,
        default_max_size: int = 540,
        default_bitrate: int = 1_000_000,
    ) -> None:
        self.host = host
        self.port = port
        self.web_dir = web_dir.resolve()
        self.adb = adb
        self.token = token or None
        self.cors_origin = cors_origin
        self.enable_shell = bool(enable_shell and self.token)
        self.max_apk_bytes = max(1, max_apk_mb) * 1024 * 1024
        self.default_fps = max(1, min(30, default_fps))
        self.default_max_size = max(320, min(1920, default_max_size))
        self.default_bitrate = max(300_000, min(12_000_000, default_bitrate))

    def _cors_headers(self) -> dict[str, str]:
        return {
            "Access-Control-Allow-Origin": self.cors_origin,
            "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Bridge-Token",
            "Access-Control-Max-Age": "600",
        }

    def _is_authorized(self, headers: dict[str, str], query: dict[str, list[str]]) -> bool:
        if not self.token:
            return True
        auth = headers.get("authorization", "")
        candidate = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
        if not candidate:
            candidate = headers.get("x-bridge-token", "").strip()
        if not candidate and "token" in query:
            candidate = query["token"][0]
        return bool(candidate) and hmac.compare_digest(candidate, self.token)

    async def _send_http(
        self,
        writer: asyncio.StreamWriter,
        status: int,
        reason: str,
        body: bytes,
        content_type: str = "application/octet-stream",
        extra_headers: dict[str, str] | None = None,
    ) -> None:
        hdrs = {
            "Content-Type": content_type,
            "Content-Length": str(len(body)),
            "Cache-Control": "no-store" if content_type.startswith("application/json") else "no-cache",
            "Connection": "close",
            **self._cors_headers(),
        }
        if extra_headers:
            hdrs.update(extra_headers)
        head = f"HTTP/1.1 {status} {reason}\r\n" + "".join(f"{k}: {v}\r\n" for k, v in hdrs.items()) + "\r\n"
        writer.write(head.encode("latin-1") + body)
        await writer.drain()

    async def _send_json(self, writer: asyncio.StreamWriter, data: Any, status: int = 200) -> None:
        reasons = {
            200: "OK", 201: "Created", 400: "Bad Request", 401: "Unauthorized",
            403: "Forbidden", 404: "Not Found", 409: "Conflict", 413: "Payload Too Large",
            500: "Internal Server Error", 503: "Service Unavailable",
        }
        raw = json.dumps(data).encode("utf-8")
        await self._send_http(writer, status, reasons.get(status, "OK"), raw, "application/json; charset=utf-8")

    async def _read_body(self, reader: asyncio.StreamReader, initial: bytes, content_length: int, limit: int) -> bytes | None:
        if content_length > limit:
            return None
        buf = bytearray(initial)
        remaining = content_length - len(buf)
        while remaining > 0:
            chunk = await reader.read(min(65536, remaining))
            if not chunk:
                break
            buf.extend(chunk)
            remaining -= len(chunk)
        return bytes(buf[:content_length])

    async def _read_multipart_apk(
        self, reader: asyncio.StreamReader, initial: bytes, content_length: int, boundary: bytes
    ) -> tuple[str | None, Path | None, str | None]:
        body = await self._read_body(reader, initial, content_length, self.max_apk_bytes + 1024 * 1024)
        if body is None:
            return None, None, f"File exceeds max size of {self.max_apk_bytes // (1024 * 1024)} MB"
        delim = b"--" + boundary
        for part in body.split(delim)[1:]:
            if part.startswith(b"--"):
                break
            if part.startswith(b"\r\n"):
                part = part[2:]
            sep = part.find(b"\r\n\r\n")
            if sep == -1:
                continue
            head_bytes = part[:sep].decode("utf-8", errors="replace")
            content = part[sep + 4 :]
            if content.endswith(b"\r\n"):
                content = content[:-2]
            m_name = re.search(r'filename="([^"]+)"', head_bytes)
            if not m_name:
                continue
            filename = Path(m_name.group(1)).name
            if not filename.lower().endswith(".apk"):
                return None, None, "Only .apk files are accepted"
            if len(content) > self.max_apk_bytes:
                return None, None, f"APK exceeds max size of {self.max_apk_bytes // (1024 * 1024)} MB"
            if not content.startswith(b"PK\x03\x04"):
                return None, None, "File is not a valid APK (ZIP header missing)"
            tmp_path = Path(tempfile.gettempdir()) / f"clouddroid_{secrets.token_hex(8)}.apk"
            tmp_path.write_bytes(content)
            return filename, tmp_path, None
        return None, None, "No APK file field found in upload"

    async def handle_client(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        upgraded = False
        try:
            raw_head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout=15.0)
        except (asyncio.IncompleteReadError, asyncio.LimitOverrunError, asyncio.TimeoutError, ConnectionError, OSError):
            writer.close()
            return

        head_end = raw_head.find(b"\r\n\r\n")
        head_text = raw_head[:head_end].decode("latin-1")
        initial_body = raw_head[head_end + 4 :]
        lines = head_text.split("\r\n")
        if not lines or len(lines[0].split()) < 2:
            writer.close()
            return
        method, raw_target = lines[0].split()[:2]
        method = method.upper()
        parsed = urllib.parse.urlsplit(raw_target)
        path = parsed.path or "/"
        query = urllib.parse.parse_qs(parsed.query)
        headers: dict[str, str] = {}
        for line in lines[1:]:
            if ":" in line:
                k, v = line.split(":", 1)
                headers[k.strip().lower()] = v.strip()

        try:
            if method == "OPTIONS":
                await self._send_http(writer, 204, "No Content", b"")
                return
            if headers.get("upgrade", "").lower() == "websocket" and path in ("/ws/stream", "/ws/logcat"):
                if not self._is_authorized(headers, query):
                    await self._send_json(writer, {"ok": False, "error": "Unauthorized"}, 401)
                    return
                upgraded = await self._handle_websocket(reader, writer, headers, path, query)
                return
            if method == "GET" and path == "/api/health":
                await self._send_json(writer, {
                    "ok": True,
                    "service": "clouddroid-bridge",
                    "adb_available": self.adb.available,
                    "auth_required": bool(self.token),
                    "shell_enabled": self.enable_shell,
                })
                return
            if path.startswith("/api/"):
                if not self._is_authorized(headers, query):
                    await self._send_json(writer, {"ok": False, "error": "Unauthorized. Provide BRIDGE_TOKEN."}, 401)
                    return
                await self._handle_api(reader, writer, method, path, query, headers, initial_body)
                return
            await self._serve_static(writer, path)
        except (ConnectionError, OSError):
            pass
        except Exception as exc:
            try:
                await self._send_json(writer, {"ok": False, "error": f"Internal error: {exc}"}, 500)
            except Exception:
                pass
        finally:
            if not upgraded:
                try:
                    writer.close()
                    await writer.wait_closed()
                except Exception:
                    pass
    async def _handle_api(
        self,
        reader: asyncio.StreamReader,
        writer: asyncio.StreamWriter,
        method: str,
        path: str,
        query: dict[str, list[str]],
        headers: dict[str, str],
        initial_body: bytes,
    ) -> None:
        content_length = int(headers.get("content-length", "0") or "0")

        async def read_json() -> dict[str, Any]:
            if content_length <= 0:
                return {}
            data = await self._read_body(reader, initial_body, content_length, 1024 * 1024)
            return json.loads(data.decode("utf-8")) if data else {}

        if method == "GET" and path == "/api/status":
            devices = await self.adb.list_devices() if self.adb.available else []
            serial = await self.adb.resolve_serial(query.get("serial", [None])[0]) if self.adb.available else None
            info = await self.adb.get_device_info(serial) if serial else None
            await self._send_json(writer, {
                "ok": True,
                "adb_available": self.adb.available,
                "adb_path": self.adb.adb_path,
                "auth_required": bool(self.token),
                "shell_enabled": self.enable_shell,
                "selected_serial": serial,
                "devices": devices,
                "device": info,
            })
            return

        if method == "GET" and path == "/api/devices":
            devices = await self.adb.list_devices() if self.adb.available else []
            await self._send_json(writer, {"ok": True, "devices": devices, "selected": self.adb.selected_serial})
            return

        if method == "POST" and path == "/api/devices/connect":
            body = await read_json()
            res = await self.adb.connect(str(body.get("address", "")))
            await self._send_json(writer, res, 200 if res["ok"] else 400)
            return

        if method == "POST" and path == "/api/devices/disconnect":
            body = await read_json()
            res = await self.adb.disconnect(str(body.get("address", "")))
            await self._send_json(writer, res, 200 if res["ok"] else 400)
            return

        if method == "POST" and path == "/api/devices/select":
            body = await read_json()
            req_serial = str(body.get("serial", "")).strip()
            if not SERIAL_RE.match(req_serial):
                await self._send_json(writer, {"ok": False, "error": "Invalid serial"}, 400)
                return
            self.adb.selected_serial = req_serial
            await self._send_json(writer, {"ok": True, "selected": req_serial})
            return

        serial = await self.adb.resolve_serial(query.get("serial", [None])[0])
        if not serial:
            await self._send_json(
                writer,
                {"ok": False, "error": "No online Android device connected via ADB"},
                503 if not self.adb.available else 409,
            )
            return

        if method == "GET" and path == "/api/device/info":
            await self._send_json(writer, {"ok": True, "device": await self.adb.get_device_info(serial)})
            return

        if method == "POST" and path == "/api/input/tap":
            b = await read_json()
            ok = await self.adb.tap(serial, int(b.get("x", 0)), int(b.get("y", 0)))
            await self._send_json(writer, {"ok": ok})
            return

        if method == "POST" and path == "/api/input/swipe":
            b = await read_json()
            ok = await self.adb.swipe(
                serial, int(b.get("x1", 0)), int(b.get("y1", 0)),
                int(b.get("x2", 0)), int(b.get("y2", 0)), int(b.get("duration_ms", 200)),
            )
            await self._send_json(writer, {"ok": ok})
            return

        if method == "POST" and path == "/api/input/key":
            b = await read_json()
            ok = await self.adb.keyevent(serial, b.get("key", ""))
            await self._send_json(writer, {"ok": ok}, 200 if ok else 400)
            return

        if method == "POST" and path == "/api/input/text":
            b = await read_json()
            ok = await self.adb.input_text(serial, str(b.get("text", "")))
            await self._send_json(writer, {"ok": ok})
            return

        if method == "POST" and path == "/api/device/display":
            b = await read_json()
            res = await self.adb.set_display(
                serial,
                width=int(b["width"]) if b.get("width") else None,
                height=int(b["height"]) if b.get("height") else None,
                density=int(b["density"]) if b.get("density") else None,
                reset=bool(b.get("reset", False)),
            )
            await self._send_json(writer, res, 200 if res["ok"] else 500)
            return

        if method == "POST" and path == "/api/device/lite":
            b = await read_json()
            res = await self.adb.set_lite_mode(serial, bool(b.get("enabled", True)))
            await self._send_json(writer, res, 200 if res["ok"] else 500)
            return

        if method == "GET" and path == "/api/store/status":
            await self._send_json(writer, {"ok": True, **(await self.adb.store_status(serial))})
            return

        if method == "POST" and path == "/api/store/open":
            b = await read_json()
            res = await self.adb.store_open(serial, str(b.get("target", "auto")), str(b.get("query", "")))
            await self._send_json(writer, res, 200 if res["ok"] else 400)
            return

        if method == "POST" and path == "/api/store/install":
            b = await read_json()
            res = await self.adb.store_install_official(serial, str(b.get("kind", "")))
            await self._send_json(writer, res, 200 if res["ok"] else 400)
            return

        if method == "POST" and path == "/api/device/rotate":
            b = await read_json()
            val = b.get("rotation")
            res = await self.adb.rotate(serial, int(val) if val is not None else None)
            await self._send_json(writer, res, 200 if res["ok"] else 500)
            return

        if method == "POST" and path == "/api/device/open-url":
            b = await read_json()
            res = await self.adb.open_url(serial, str(b.get("url", "")))
            await self._send_json(writer, res, 200 if res["ok"] else 400)
            return

        if method == "GET" and path == "/api/screenshot":
            png = await self.adb.screencap_png(serial)
            if not png:
                await self._send_json(writer, {"ok": False, "error": "Failed to capture screenshot"}, 500)
                return
            ts = time.strftime("%Y%m%d_%H%M%S")
            await self._send_http(
                writer, 200, "OK", png, "image/png",
                {"Content-Disposition": f'attachment; filename="android_{ts}.png"'},
            )
            return

        if method == "GET" and path == "/api/apps":
            pkgs = await self.adb.list_packages(serial)
            await self._send_json(writer, {"ok": True, "packages": pkgs})
            return

        if method == "POST" and path.startswith("/api/apps/") and path.endswith("/launch"):
            pkg = urllib.parse.unquote(path[len("/api/apps/") : -len("/launch")]).strip("/")
            res = await self.adb.launch_package(serial, pkg)
            await self._send_json(writer, res, 200 if res["ok"] else 400)
            return

        if method == "DELETE" and path.startswith("/api/apps/"):
            pkg = urllib.parse.unquote(path[len("/api/apps/") :]).strip("/")
            res = await self.adb.uninstall_package(serial, pkg)
            await self._send_json(writer, res, 200 if res["ok"] else 400)
            return

        if method == "POST" and path == "/api/apk/upload":
            ctype = headers.get("content-type", "")
            m_bound = re.search(r"boundary=([^;\s]+)", ctype, re.IGNORECASE)
            if not m_bound:
                await self._send_json(writer, {"ok": False, "error": "Expected multipart/form-data"}, 400)
                return
            boundary = m_bound.group(1).strip('"').encode("latin-1")
            filename, tmp_path, err = await self._read_multipart_apk(reader, initial_body, content_length, boundary)
            if err or not tmp_path:
                await self._send_json(writer, {"ok": False, "error": err or "Upload failed"}, 400)
                return
            try:
                res = await self.adb.install_apk(serial, tmp_path)
                res["filename"] = filename
                await self._send_json(writer, res, 200 if res["ok"] else 400)
            finally:
                try:
                    tmp_path.unlink(missing_ok=True)
                except Exception:
                    pass
            return

        if method == "POST" and path == "/api/shell":
            if not self.enable_shell:
                await self._send_json(
                    writer,
                    {"ok": False, "error": "Remote shell disabled. Set ENABLE_SHELL=true and BRIDGE_TOKEN."},
                    403,
                )
                return
            b = await read_json()
            cmd = str(b.get("command", "")).strip()
            if not cmd or len(cmd) > 500:
                await self._send_json(writer, {"ok": False, "error": "Invalid command"}, 400)
                return
            code, out, err = await self.adb.run(["shell", cmd], serial=serial, timeout=15.0)
            await self._send_json(writer, {"ok": code == 0, "code": code, "stdout": out, "stderr": err})
            return

        await self._send_json(writer, {"ok": False, "error": f"Unknown API endpoint: {method} {path}"}, 404)

    async def _serve_static(self, writer: asyncio.StreamWriter, raw_path: str) -> None:
        rel = urllib.parse.unquote(raw_path).lstrip("/")
        if not rel or rel.endswith("/"):
            rel = rel + "index.html"
        target = (self.web_dir / rel).resolve()
        try:
            target.relative_to(self.web_dir)
        except ValueError:
            await self._send_json(writer, {"ok": False, "error": "Forbidden"}, 403)
            return
        if not target.is_file():
            if "." not in Path(rel).name:
                target = self.web_dir / "index.html"
            else:
                await self._send_json(writer, {"ok": False, "error": "Not found"}, 404)
                return
        if not target.is_file():
            await self._send_json(writer, {"ok": False, "error": "Frontend assets not found"}, 404)
            return
        mime = EXTRA_MIME.get(target.suffix.lower()) or mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        await self._send_http(writer, 200, "OK", target.read_bytes(), mime)

    async def _handle_websocket(
        self,
        reader: asyncio.StreamReader,
        writer: asyncio.StreamWriter,
        headers: dict[str, str],
        path: str,
        query: dict[str, list[str]],
    ) -> bool:
        key = headers.get("sec-websocket-key", "")
        if not key:
            await self._send_json(writer, {"ok": False, "error": "Missing Sec-WebSocket-Key"}, 400)
            return False
        accept = base64.b64encode(hashlib.sha1((key + WS_MAGIC).encode("latin-1")).digest()).decode("latin-1")
        resp = (
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Accept: {accept}\r\n\r\n"
        )
        writer.write(resp.encode("latin-1"))
        await writer.drain()

        ws = WebSocketConn(reader, writer)
        try:
            if path == "/ws/stream":
                await self._ws_stream(ws, query)
            elif path == "/ws/logcat":
                await self._ws_logcat(ws, query)
        finally:
            await ws.close()
        return True

    async def _ws_stream(self, ws: WebSocketConn, query: dict[str, list[str]]) -> None:
        serial = await self.adb.resolve_serial(query.get("serial", [None])[0])
        if not serial:
            await ws.send_json({"type": "error", "message": "No online Android device connected via ADB"})
            return

        mode = query.get("mode", ["screencap"])[0].lower()
        if mode not in ("auto", "screencap", "h264"):
            mode = "screencap"
        fps = max(1, min(30, int(query.get("fps", [str(self.default_fps)])[0] or self.default_fps)))
        max_size = max(320, min(1920, int(query.get("max_size", [str(self.default_max_size)])[0] or self.default_max_size)))

        state: dict[str, Any] = {
            "mode": "h264" if mode in ("auto", "h264") else "screencap",
            "fps": fps,
            "max_size": max_size,
            "stop": False,
        }
        w, h = await self.adb.get_display_size(serial, force=True)
        await ws.send_json({"type": "hello", "serial": serial, "mode": state["mode"], "width": w, "height": h, "fps": state["fps"]})

        async def recv_loop() -> None:
            while not ws.closed and not state["stop"]:
                msg = await ws.recv()
                if msg is None:
                    break
                opcode, payload = msg
                if opcode != 0x1:
                    continue
                try:
                    cmd = json.loads(payload.decode("utf-8"))
                except Exception:
                    continue
                ctype = cmd.get("type")
                if ctype == "tap":
                    asyncio.create_task(self.adb.tap(serial, int(cmd.get("x", 0)), int(cmd.get("y", 0))))
                elif ctype == "swipe":
                    asyncio.create_task(self.adb.swipe(
                        serial, int(cmd.get("x1", 0)), int(cmd.get("y1", 0)),
                        int(cmd.get("x2", 0)), int(cmd.get("y2", 0)), int(cmd.get("duration_ms", 200)),
                    ))
                elif ctype == "key":
                    asyncio.create_task(self.adb.keyevent(serial, cmd.get("key", "")))
                elif ctype == "text":
                    asyncio.create_task(self.adb.input_text(serial, str(cmd.get("text", ""))))
                elif ctype == "set_fps":
                    state["fps"] = max(1, min(30, int(cmd.get("fps", state["fps"]))))
                elif ctype == "set_mode":
                    new_mode = str(cmd.get("mode", "screencap")).lower()
                    if new_mode in ("screencap", "h264"):
                        state["mode"] = new_mode
                elif ctype == "ping":
                    await ws.send_json({"type": "pong", "ts": cmd.get("ts")})
            state["stop"] = True

        async def stream_screencap() -> None:
            frames = 0
            total_bytes = 0
            last_report = time.monotonic()
            last_dim_check = time.monotonic()
            while not ws.closed and not state["stop"] and state["mode"] == "screencap":
                t0 = time.monotonic()
                png = await self.adb.screencap_png(serial)
                if png:
                    await ws.send_binary(bytes([FRAME_TYPE_PNG]) + png)
                    frames += 1
                    total_bytes += len(png)
                now = time.monotonic()
                if now - last_dim_check >= 4.0:
                    nw, nh = await self.adb.get_display_size(serial, force=True)
                    last_dim_check = now
                    await ws.send_json({"type": "dims", "width": nw, "height": nh})
                if now - last_report >= 1.0:
                    dt = max(0.001, now - last_report)
                    await ws.send_json({
                        "type": "stats", "mode": "screencap",
                        "fps": round(frames / dt, 1), "kbps": round((total_bytes * 8) / (dt * 1000), 1),
                    })
                    frames = 0
                    total_bytes = 0
                    last_report = now
                sleep_for = (1.0 / max(1, state["fps"])) - (time.monotonic() - t0)
                if sleep_for > 0.005:
                    await asyncio.sleep(sleep_for)

        async def stream_h264() -> None:
            assert self.adb.adb_path
            while not ws.closed and not state["stop"] and state["mode"] == "h264":
                dw, dh = await self.adb.get_display_size(serial, force=True)
                scale = min(1.0, state["max_size"] / max(dw, dh))
                sw = max(2, int(round(dw * scale / 2) * 2))
                sh = max(2, int(round(dh * scale / 2) * 2))
                proc = await asyncio.create_subprocess_exec(
                    self.adb.adb_path, "-s", serial, "exec-out", "screenrecord",
                    "--output-format=h264", "--bit-rate", str(self.default_bitrate),
                    "--size", f"{sw}x{sh}", "--time-limit", "170", "-",
                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                )
                assert proc.stdout is not None
                sent_any = False
                byte_count = 0
                last_report = time.monotonic()
                start_t = time.monotonic()
                try:
                    while not ws.closed and not state["stop"] and state["mode"] == "h264":
                        try:
                            chunk = await asyncio.wait_for(proc.stdout.read(32768), timeout=3.0)
                        except asyncio.TimeoutError:
                            if proc.returncode is not None:
                                break
                            continue
                        if not chunk:
                            break
                        sent_any = True
                        byte_count += len(chunk)
                        await ws.send_binary(bytes([FRAME_TYPE_H264]) + chunk)
                        now = time.monotonic()
                        if now - last_report >= 1.0:
                            dt = max(0.001, now - last_report)
                            await ws.send_json({
                                "type": "stats", "mode": "h264",
                                "kbps": round((byte_count * 8) / (dt * 1000), 1),
                                "width": sw, "height": sh,
                            })
                            byte_count = 0
                            last_report = now
                finally:
                    if proc.returncode is None:
                        try:
                            proc.kill()
                            await proc.wait()
                        except Exception:
                            pass
                if not sent_any and (time.monotonic() - start_t) < 6.0 and not state["stop"] and not ws.closed:
                    state["mode"] = "screencap"
                    await ws.send_json({
                        "type": "mode_fallback", "mode": "screencap",
                        "reason": "H.264 screenrecord unavailable on this device; switched to universal screencap mode.",
                    })
                    break

        async def send_loop() -> None:
            while not ws.closed and not state["stop"]:
                if state["mode"] == "h264":
                    await stream_h264()
                else:
                    await stream_screencap()

        recv_task = asyncio.create_task(recv_loop())
        send_task = asyncio.create_task(send_loop())
        done, pending = await asyncio.wait({recv_task, send_task}, return_when=asyncio.FIRST_COMPLETED)
        state["stop"] = True
        for task in pending:
            task.cancel()
        await asyncio.gather(*done, *pending, return_exceptions=True)

    async def _ws_logcat(self, ws: WebSocketConn, query: dict[str, list[str]]) -> None:
        serial = await self.adb.resolve_serial(query.get("serial", [None])[0])
        if not serial or not self.adb.adb_path:
            await ws.send_json({"type": "error", "message": "No online Android device connected"})
            return
        proc = await asyncio.create_subprocess_exec(
            self.adb.adb_path, "-s", serial, "logcat", "-v", "time", "-T", "150",
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        )
        assert proc.stdout is not None
        await ws.send_json({"type": "hello", "serial": serial})

        async def wait_close() -> None:
            while not ws.closed:
                if await ws.recv() is None:
                    break

        async def pump_logs() -> None:
            while not ws.closed:
                line_bytes = await proc.stdout.readline()
                if not line_bytes:
                    break
                line = line_bytes.decode("utf-8", errors="replace").rstrip("\r\n")
                m = LOGCAT_LEVEL_RE.search(line)
                await ws.send_json({"type": "log", "level": m.group(1) if m else "I", "line": line})

        t_close = asyncio.create_task(wait_close())
        t_pump = asyncio.create_task(pump_logs())
        done, pending = await asyncio.wait({t_close, t_pump}, return_when=asyncio.FIRST_COMPLETED)
        if proc.returncode is None:
            try:
                proc.kill()
                await proc.wait()
            except Exception:
                pass
        for task in pending:
            task.cancel()
        await asyncio.gather(*done, *pending, return_exceptions=True)

    async def serve(self) -> None:
        if self.adb.available and self.adb.selected_serial and ":" in self.adb.selected_serial:
            asyncio.create_task(self._auto_connect_loop(self.adb.selected_serial))
        server = await asyncio.start_server(self.handle_client, self.host, self.port)
        addrs = ", ".join(str(sock.getsockname()) for sock in (server.sockets or []))
        print(f"[CloudDroid] Listening on http://{addrs}")
        print(f"[CloudDroid] Static UI: {self.web_dir}")
        print(f"[CloudDroid] ADB: {self.adb.adb_path or 'NOT FOUND (UI + Preview Mode still works)'}")
        print(f"[CloudDroid] Auth token: {'ENABLED' if self.token else 'OFF (localhost dev only)'}")
        print(f"[CloudDroid] Shell endpoint: {'ENABLED' if self.enable_shell else 'DISABLED'}")
        async with server:
            await server.serve_forever()

    async def _auto_connect_loop(self, target: str) -> None:
        for attempt in range(1, 31):
            res = await self.adb.connect(target)
            if res.get("ok"):
                print(f"[CloudDroid] Connected to ADB target {target}")
                return
            await asyncio.sleep(min(10, 2 + attempt))


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="CloudDroid zero-dependency ADB Web Bridge")
    p.add_argument("--host", default=os.environ.get("HOST", "127.0.0.1"))
    p.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8080")))
    p.add_argument("--adb", default=os.environ.get("ADB_PATH"))
    p.add_argument("--serial", default=os.environ.get("DEFAULT_DEVICE"))
    p.add_argument("--token", default=os.environ.get("BRIDGE_TOKEN"))
    p.add_argument("--cors-origin", default=os.environ.get("CORS_ORIGIN", "*"))
    p.add_argument("--enable-shell", action="store_true", default=os.environ.get("ENABLE_SHELL", "").lower() == "true")
    p.add_argument("--web-dir", default=os.environ.get("WEB_DIR", str(Path(__file__).resolve().parent.parent / "web")))
    p.add_argument("--max-apk-mb", type=int, default=int(os.environ.get("MAX_APK_MB", "250")))
    p.add_argument("--fps", type=int, default=int(os.environ.get("STREAM_FPS", "8")))
    return p.parse_args()


def main() -> None:
    args = parse_args()
    adb = AdbManager(find_adb(args.adb), default_serial=args.serial)
    srv = BridgeServer(
        host=args.host,
        port=args.port,
        web_dir=Path(args.web_dir),
        adb=adb,
        token=args.token,
        cors_origin=args.cors_origin,
        enable_shell=args.enable_shell,
        max_apk_mb=args.max_apk_mb,
        default_fps=args.fps,
    )
    try:
        asyncio.run(srv.serve())
    except KeyboardInterrupt:
        print("\n[CloudDroid] Shutting down.")
        sys.exit(0)


if __name__ == "__main__":
    main()