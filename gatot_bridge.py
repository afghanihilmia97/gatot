from __future__ import annotations

import base64
import collections
import ctypes
import hmac
import io
import json
import os
import platform
import re
import secrets
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import mss
import psutil
from google import genai
from google.genai import types
from PIL import Image

from core.gemini_model import (
    DEFAULT_TEXT_MODEL,
    candidate_text_models,
    is_model_fallback_error,
    mark_model_unavailable,
)
from memory.memory_manager import format_memory_for_prompt, load_memory, update_memory


def _base_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).parent
    return Path(__file__).resolve().parent


BASE_DIR = _base_dir()
API_CONFIG_PATH = BASE_DIR / "config" / "api_keys.json"
PROMPT_PATH = BASE_DIR / "core" / "prompt.txt"
DEFAULT_HOST = os.getenv("GATOT_BRIDGE_HOST", "127.0.0.1")
DEFAULT_PORT = int(os.getenv("GATOT_BRIDGE_PORT", "8765"))
_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0) if platform.system() == "Windows" else 0

_LOGS: collections.deque[dict[str, str]] = collections.deque(maxlen=60)
_LOG_LOCK = threading.Lock()
_UI_REF: Any = None
_SERVER_INSTANCE: ThreadingHTTPServer | None = None
_LAST_NET = psutil.net_io_counters()
_LAST_NET_TS = time.time()


def _record_log(source: str, text: str) -> None:
    entry = {
        "ts": datetime.now(timezone.utc).isoformat(),
        "source": source,
        "text": text,
    }
    with _LOG_LOCK:
        _LOGS.append(entry)
    if _UI_REF is not None:
        try:
            _UI_REF.write_log(f"{source}: {text}")
        except Exception:
            pass


def _load_config() -> dict[str, Any]:
    if not API_CONFIG_PATH.exists():
        return {}
    try:
        return json.loads(API_CONFIG_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _save_config(data: dict[str, Any]) -> None:
    API_CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
    API_CONFIG_PATH.write_text(json.dumps(data, indent=4), encoding="utf-8")


def get_bridge_secret() -> str:
    env_secret = os.getenv("GATOT_BRIDGE_SECRET", "").strip()
    if env_secret:
        return env_secret

    cfg = _load_config()
    secret = str(cfg.get("bridge_secret", "")).strip()
    if secret:
        return secret

    secret = secrets.token_urlsafe(32)
    cfg["bridge_secret"] = secret
    try:
        _save_config(cfg)
    except Exception:
        pass
    return secret


def _get_gemini_api_key() -> str:
    env_key = os.getenv("GEMINI_API_KEY", "").strip()
    if env_key:
        return env_key
    cfg = _load_config()
    key = str(cfg.get("gemini_api_key", "")).strip()
    if not key:
        raise RuntimeError("gemini_api_key belum diisi di config/api_keys.json")
    return key


def _load_system_prompt() -> str:
    try:
        return PROMPT_PATH.read_text(encoding="utf-8")
    except Exception:
        return (
            "You are Gatot, a sharp and efficient AI assistant running on the user's Windows PC. "
            "Be concise, direct, and always use the provided tools to complete local computer tasks. "
            "Never claim you performed a local action unless you actually called the tool."
        )


def _get_gpu_util() -> float:
    try:
        result = subprocess.run(
            ["nvidia-smi", "--query-gpu=utilization.gpu", "--format=csv,noheader,nounits"],
            capture_output=True,
            text=True,
            timeout=2,
            creationflags=_NO_WINDOW,
        )
        if result.returncode == 0:
            vals = [float(v.strip()) for v in result.stdout.splitlines() if v.strip()]
            if vals:
                return round(sum(vals) / len(vals), 1)
    except Exception:
        pass
    return -1.0


def _collect_metrics() -> dict[str, float]:
    global _LAST_NET, _LAST_NET_TS
    try:
        from ui import _metrics as ui_metrics

        snap = ui_metrics.snapshot()
        return {
            "cpu": round(float(snap.get("cpu", 0.0)), 1),
            "mem": round(float(snap.get("mem", 0.0)), 1),
            "net": round(float(snap.get("net", 0.0)), 2),
            "gpu": round(float(snap.get("gpu", -1.0)), 1),
            "tmp": round(float(snap.get("tmp", -1.0)), 1),
        }
    except Exception:
        pass

    cpu = round(psutil.cpu_percent(interval=0.1), 1)
    mem = round(psutil.virtual_memory().percent, 1)
    nc = psutil.net_io_counters()
    now = time.time()
    dt = max(now - _LAST_NET_TS, 0.001)
    net = round(((nc.bytes_sent - _LAST_NET.bytes_sent) + (nc.bytes_recv - _LAST_NET.bytes_recv)) / dt / (1024 * 1024), 2)
    _LAST_NET = nc
    _LAST_NET_TS = now
    return {
        "cpu": cpu,
        "mem": mem,
        "net": max(net, 0.0),
        "gpu": _get_gpu_util(),
        "tmp": -1.0,
    }


def _get_battery_info() -> dict[str, Any]:
    try:
        batt = psutil.sensors_battery()
        if batt is None:
            return {"present": False, "percent": None, "plugged": None}
        return {
            "present": True,
            "percent": round(float(batt.percent), 1),
            "plugged": bool(batt.power_plugged),
        }
    except Exception:
        return {"present": False, "percent": None, "plugged": None}


_PROTECTED_PROCS = {
    "system",
    "system idle process",
    "registry",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "winlogon.exe",
    "services.exe",
    "lsass.exe",
    "svchost.exe",
    "explorer.exe",
    "dwm.exe",
    "gatotagent.exe",
}


def _get_top_processes(limit: int = 10) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for proc in psutil.process_iter(["pid", "name", "memory_info", "cpu_percent"]):
        try:
            info = proc.info
            pid = int(info.get("pid") or 0)
            if pid <= 4:
                continue
            name = str(info.get("name") or "")
            mem_info = info.get("memory_info")
            mem_mb = round((mem_info.rss / (1024 * 1024)), 1) if mem_info else 0.0
            cpu_pct = round(float(info.get("cpu_percent") or 0.0), 1)
            rows.append(
                {
                    "pid": pid,
                    "name": name,
                    "mem_mb": mem_mb,
                    "cpu_pct": cpu_pct,
                    "protected": name.lower() in _PROTECTED_PROCS,
                }
            )
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue
    rows.sort(key=lambda r: r["mem_mb"], reverse=True)
    return rows[:limit]


def _kill_process(pid: int) -> dict[str, Any]:
    pid = int(pid)
    if pid <= 4:
        raise ValueError("Tidak diizinkan menutup proses sistem.")
    proc = psutil.Process(pid)
    name = proc.name()
    if name.lower() in _PROTECTED_PROCS:
        raise ValueError(f"Proses sistem '{name}' dilindungi dan tidak boleh ditutup.")
    proc.terminate()
    try:
        proc.wait(timeout=3)
    except psutil.TimeoutExpired:
        proc.kill()
    _record_log("PROC", f"Closed process {name} (PID {pid})")
    return {"ok": True, "pid": pid, "name": name, "message": f"Proses {name} (PID {pid}) berhasil ditutup."}


def _pick_monitor(sct: Any, monitor_idx: int = 1) -> dict[str, Any]:
    total = len(sct.monitors)
    if monitor_idx == 0:
        return sct.monitors[0]
    if 1 <= monitor_idx < total:
        return sct.monitors[monitor_idx]
    return sct.monitors[1] if total > 1 else sct.monitors[0]


def _remote_click(
    x_ratio: float,
    y_ratio: float,
    button: str = "left",
    double: bool = False,
    monitor_idx: int = 1,
) -> dict[str, Any]:
    if platform.system() != "Windows":
        raise RuntimeError("Remote click hanya didukung di Windows.")
    xr = max(0.0, min(1.0, float(x_ratio)))
    yr = max(0.0, min(1.0, float(y_ratio)))
    with mss.mss() as sct:
        mon = _pick_monitor(sct, monitor_idx)
        abs_x = int(mon["left"] + xr * mon["width"])
        abs_y = int(mon["top"] + yr * mon["height"])

    user32 = ctypes.windll.user32
    user32.SetCursorPos(abs_x, abs_y)
    time.sleep(0.03)
    down_flag, up_flag = (0x0008, 0x0010) if button == "right" else (0x0002, 0x0004)
    clicks = 2 if double else 1
    for _ in range(clicks):
        user32.mouse_event(down_flag, 0, 0, 0, 0)
        time.sleep(0.02)
        user32.mouse_event(up_flag, 0, 0, 0, 0)
        if clicks > 1:
            time.sleep(0.06)
    _record_log("CLICK", f"Remote {button} click at ({abs_x}, {abs_y})")
    return {"ok": True, "x": abs_x, "y": abs_y, "button": button, "double": double}


def _power_action(action: str) -> dict[str, Any]:
    if platform.system() != "Windows":
        raise RuntimeError("Kontrol daya hanya didukung di Windows.")
    act = action.strip().lower()
    if act == "lock":
        ctypes.windll.user32.LockWorkStation()
        _record_log("POWER", "Laptop locked remotely")
        return {"ok": True, "action": "lock", "message": "Layar laptop berhasil dikunci."}
    if act == "mute":
        VK_VOLUME_MUTE = 0xAD
        ctypes.windll.user32.keybd_event(VK_VOLUME_MUTE, 0, 0, 0)
        ctypes.windll.user32.keybd_event(VK_VOLUME_MUTE, 0, 2, 0)
        _record_log("POWER", "Audio mute toggled remotely")
        return {"ok": True, "action": "mute", "message": "Status mute audio laptop diubah."}
    if act == "sleep":
        _record_log("POWER", "Laptop entering sleep mode")
        threading.Timer(
            1.0,
            lambda: ctypes.windll.powrprof.SetSuspendState(0, 1, 0),
        ).start()
        return {"ok": True, "action": "sleep", "message": "Laptop masuk ke mode Sleep dalam 1 detik."}
    if act == "restart":
        _record_log("POWER", "Laptop restarting in 5s")
        subprocess.Popen(["shutdown", "/r", "/t", "5"], creationflags=_NO_WINDOW)
        return {"ok": True, "action": "restart", "message": "Laptop akan restart dalam 5 detik."}
    raise ValueError(f"Aksi daya tidak dikenal: {action}")


def _show_popup_message(title: str, message: str) -> dict[str, Any]:
    title = (title or "Pesan dari Gatot Remote").strip()[:80]
    message = (message or "").strip()[:600]
    if not message:
        raise ValueError("Isi pesan popup tidak boleh kosong.")
    if platform.system() == "Windows":
        MB_ICONINFO = 0x40
        MB_TOPMOST = 0x40000
        threading.Thread(
            target=lambda: ctypes.windll.user32.MessageBoxW(0, message, title, MB_ICONINFO | MB_TOPMOST),
            daemon=True,
        ).start()
    _record_log("POPUP", f"Displayed popup: {title}")
    return {"ok": True, "title": title, "message": "Pesan popup ditampilkan di layar laptop."}


def _resolve_safe_dir(root_name: str, subpath: str = "") -> tuple[Path, Path]:
    home = Path.home()
    roots = {
        "desktop": home / "Desktop",
        "documents": home / "Documents",
        "downloads": home / "Downloads",
        "home": home,
    }
    base = roots.get((root_name or "desktop").lower(), home / "Desktop").resolve()
    rel = (subpath or "").strip().lstrip("/\\")
    target = (base / rel).resolve() if rel else base
    if target != base and base not in target.parents:
        raise ValueError("Akses di luar folder yang diizinkan ditolak.")
    return base, target


def _fs_list(root_name: str = "desktop", subpath: str = "") -> dict[str, Any]:
    base, target = _resolve_safe_dir(root_name, subpath)
    if not target.exists() or not target.is_dir():
        raise FileNotFoundError(f"Folder tidak ditemukan: {target}")

    entries: list[dict[str, Any]] = []
    for item in sorted(target.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))[:120]:
        try:
            st = item.stat()
            rel = str(item.relative_to(base)).replace("\\", "/")
            entries.append(
                {
                    "name": item.name,
                    "path": rel,
                    "is_dir": item.is_dir(),
                    "size": 0 if item.is_dir() else st.st_size,
                    "modified": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
                }
            )
        except OSError:
            continue

    current_rel = "" if target == base else str(target.relative_to(base)).replace("\\", "/")
    return {
        "ok": True,
        "root": root_name.lower(),
        "subpath": current_rel,
        "full_path": str(target),
        "entries": entries,
    }


def _fs_download(root_name: str = "desktop", subpath: str = "") -> dict[str, Any]:
    _, target = _resolve_safe_dir(root_name, subpath)
    if not target.exists() or not target.is_file():
        raise FileNotFoundError("File tidak ditemukan.")
    size = target.stat().st_size
    if size > 2_500_000:
        raise ValueError(f"Ukuran file terlalu besar ({round(size / 1_048_576, 2)} MB). Maksimal 2.5 MB.")
    b64 = base64.b64encode(target.read_bytes()).decode("ascii")
    _record_log("FILE", f"Downloaded {target.name} ({size} bytes)")
    return {
        "ok": True,
        "name": target.name,
        "size": size,
        "content_base64": b64,
    }


def _fs_upload(root_name: str, subpath: str, filename: str, content_base64: str) -> dict[str, Any]:
    _, folder = _resolve_safe_dir(root_name, subpath)
    folder.mkdir(parents=True, exist_ok=True)
    safe_name = Path(filename or "upload.bin").name
    dest = (folder / safe_name).resolve()
    if folder not in dest.parents:
        raise ValueError("Nama file tidak valid.")
    raw = base64.b64decode(content_base64)
    if len(raw) > 2_500_000:
        raise ValueError("Ukuran upload maksimal 2.5 MB.")
    dest.write_bytes(raw)
    _record_log("FILE", f"Uploaded {safe_name} ({len(raw)} bytes) to {folder}")
    return {"ok": True, "name": safe_name, "size": len(raw), "saved_to": str(dest)}


def _clipboard_get() -> dict[str, Any]:
    if platform.system() != "Windows":
        raise RuntimeError("Clipboard sync hanya didukung di Windows.")
    res = subprocess.run(
        ["powershell", "-NoProfile", "-Command", "Get-Clipboard -Raw"],
        capture_output=True,
        text=True,
        timeout=5,
        creationflags=_NO_WINDOW,
    )
    text = (res.stdout or "")[:20000]
    return {"ok": True, "text": text, "length": len(text)}


def _clipboard_set(text: str) -> dict[str, Any]:
    if platform.system() != "Windows":
        raise RuntimeError("Clipboard sync hanya didukung di Windows.")
    clean = str(text or "")[:20000]
    b64 = base64.b64encode(clean.encode("utf-8")).decode("ascii")
    ps = f"$t = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('{b64}')); Set-Clipboard -Value $t"
    res = subprocess.run(
        ["powershell", "-NoProfile", "-Command", ps],
        capture_output=True,
        text=True,
        timeout=5,
        creationflags=_NO_WINDOW,
    )
    if res.returncode != 0:
        raise RuntimeError(res.stderr.strip() or "Gagal menulis clipboard.")
    _record_log("CLIP", f"Clipboard updated ({len(clean)} chars)")
    return {"ok": True, "length": len(clean), "message": f"Teks ({len(clean)} karakter) disalin ke clipboard laptop."}


def _is_gatot_desktop_open() -> bool:
    if platform.system() != "Windows":
        return _UI_REF is not None
    try:
        hwnd = ctypes.windll.user32.FindWindowW(None, "Gatot — MARK XXXIX")
        return bool(hwnd)
    except Exception:
        return _UI_REF is not None


def _wake_gatot_desktop() -> dict[str, Any]:
    if platform.system() == "Windows":
        try:
            user32 = ctypes.windll.user32
            hwnd = user32.FindWindowW(None, "Gatot — MARK XXXIX")
            if hwnd:
                user32.ShowWindow(hwnd, 9)
                user32.SetForegroundWindow(hwnd)
                _record_log("BRIDGE", "Gatot desktop window focused remotely")
                return {"ok": True, "status": "focused", "gatot_ui_open": True}
        except Exception:
            pass

    venv_pythonw = BASE_DIR / ".venv" / "Scripts" / "pythonw.exe"
    if venv_pythonw.exists():
        pythonw = venv_pythonw
    else:
        pythonw = Path(sys.base_prefix) / "pythonw.exe"
        if not pythonw.exists():
            pythonw = Path(sys.executable)

    subprocess.Popen(
        [str(pythonw), str(BASE_DIR / "main.py")],
        cwd=str(BASE_DIR),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=_NO_WINDOW,
    )
    _record_log("BRIDGE", "Gatot desktop launched remotely")
    return {"ok": True, "status": "launched", "gatot_ui_open": True}


def _capture_screen_jpeg(
    max_width: int = 1280,
    quality: int = 72,
    monitor_idx: int = 1,
) -> dict[str, Any]:
    with mss.mss() as sct:
        monitor = _pick_monitor(sct, monitor_idx)
        raw = sct.grab(monitor)
        img = Image.frombytes("RGB", raw.size, raw.bgra, "raw", "BGRX")

    if img.width > max_width:
        ratio = max_width / float(img.width)
        img = img.resize((max_width, int(img.height * ratio)), Image.Resampling.LANCZOS)

    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=quality, optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return {
        "ok": True,
        "mime": "image/jpeg",
        "width": img.width,
        "height": img.height,
        "captured_at": datetime.now(timezone.utc).isoformat(),
        "image_base64": b64,
    }


def _record_screen_clip(
    duration_sec: int = 10,
    fps: int = 4,
    max_width: int = 854,
    quality: int = 60,
    monitor_idx: int = 1,
) -> dict[str, Any]:
    duration_sec = max(3, min(int(duration_sec), 20))
    fps = max(2, min(int(fps), 6))
    interval = 1.0 / float(fps)
    total_frames = duration_sec * fps
    frames: list[Image.Image] = []
    width, height = 0, 0

    with mss.mss() as sct:
        monitor = _pick_monitor(sct, monitor_idx)
        start_t = time.monotonic()
        for idx in range(total_frames):
            raw = sct.grab(monitor)
            img = Image.frombytes("RGB", raw.size, raw.bgra, "raw", "BGRX")
            if img.width > max_width:
                ratio = max_width / float(img.width)
                img = img.resize((max_width, int(img.height * ratio)), Image.Resampling.BILINEAR)
            if idx == 0:
                width, height = img.size
            frames.append(img)

            next_tick = start_t + (idx + 1) * interval
            sleep_for = next_tick - time.monotonic()
            if sleep_for > 0:
                time.sleep(sleep_for)

    if not frames:
        raise RuntimeError("Gagal merekam frame layar.")

    buf = io.BytesIO()
    frames[0].save(
        buf,
        format="WEBP",
        save_all=True,
        append_images=frames[1:],
        duration=int(round(1000 / fps)),
        loop=0,
        quality=quality,
        method=4,
    )
    raw_bytes = buf.getvalue()
    b64 = base64.b64encode(raw_bytes).decode("ascii")
    return {
        "ok": True,
        "kind": "screen_record",
        "mime": "image/webp",
        "width": width,
        "height": height,
        "duration_sec": duration_sec,
        "fps": fps,
        "frames": len(frames),
        "size_kb": round(len(raw_bytes) / 1024.0, 1),
        "captured_at": datetime.now(timezone.utc).isoformat(),
        "image_base64": b64,
    }


def _capture_camera_jpeg(max_width: int = 1280, quality: int = 76) -> dict[str, Any]:
    import cv2

    cap = None
    try:
        if platform.system() == "Windows":
            cap = cv2.VideoCapture(0, cv2.CAP_DSHOW)
            if not cap.isOpened():
                cap.release()
                cap = cv2.VideoCapture(0)
        else:
            cap = cv2.VideoCapture(0)

        if not cap.isOpened():
            raise RuntimeError("Kamera laptop tidak terdeteksi atau sedang dipakai aplikasi lain.")

        frame = None
        for _ in range(5):
            ok, candidate = cap.read()
            if ok and candidate is not None:
                frame = candidate
            time.sleep(0.06)

        if frame is None:
            raise RuntimeError("Gagal membaca gambar dari kamera laptop.")

        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        img = Image.fromarray(rgb)
        if img.width > max_width:
            ratio = max_width / float(img.width)
            img = img.resize((max_width, int(img.height * ratio)), Image.Resampling.LANCZOS)

        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=quality, optimize=True)
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        return {
            "ok": True,
            "mime": "image/jpeg",
            "width": img.width,
            "height": img.height,
            "captured_at": datetime.now(timezone.utc).isoformat(),
            "image_base64": b64,
        }
    finally:
        if cap is not None:
            cap.release()


def _scan_wifi_windows() -> dict[str, Any]:
    if platform.system() != "Windows":
        return {"connected_ssid": "", "access_points": []}

    connected_ssid = ""
    try:
        iface = subprocess.run(
            ["netsh", "wlan", "show", "interfaces"],
            capture_output=True,
            text=True,
            timeout=4,
            creationflags=_NO_WINDOW,
        )
        if iface.returncode == 0:
            for line in iface.stdout.splitlines():
                m = re.match(r"^\s*SSID\s*:\s*(.+?)\s*$", line)
                if m and not line.strip().startswith("BSSID"):
                    connected_ssid = m.group(1).strip()
                    break
    except Exception:
        pass

    access_points: list[dict[str, Any]] = []
    try:
        scan = subprocess.run(
            ["netsh", "wlan", "show", "networks", "mode=bssid"],
            capture_output=True,
            text=True,
            timeout=5,
            creationflags=_NO_WINDOW,
        )
        if scan.returncode == 0:
            current_bssid = ""
            current_signal: int | None = None
            current_channel: int | None = None

            def _flush():
                nonlocal current_bssid, current_signal, current_channel
                if current_bssid:
                    dbm = int(round((current_signal / 2.0) - 100)) if current_signal is not None else -70
                    ap: dict[str, Any] = {
                        "macAddress": current_bssid,
                        "signalStrength": dbm,
                    }
                    if current_channel is not None:
                        ap["channel"] = current_channel
                    access_points.append(ap)
                current_bssid = ""
                current_signal = None
                current_channel = None

            for line in scan.stdout.splitlines():
                m_bssid = re.search(r"BSSID\s+\d+\s*:\s*([0-9a-fA-F:]{17})", line)
                if m_bssid:
                    _flush()
                    current_bssid = m_bssid.group(1).lower()
                    continue
                m_sig = re.search(r"Signal\s*:\s*(\d+)%", line)
                if m_sig and current_bssid:
                    current_signal = int(m_sig.group(1))
                    continue
                m_ch = re.search(r"Channel\s*:\s*(\d+)", line)
                if m_ch and current_bssid:
                    current_channel = int(m_ch.group(1))
            _flush()
    except Exception:
        pass

    return {"connected_ssid": connected_ssid, "access_points": access_points}


def _get_google_wifi_geo(access_points: list[dict[str, Any]]) -> dict[str, Any]:
    api_key = os.getenv("GOOGLE_GEOLOCATION_API_KEY", "").strip()
    if not api_key:
        cfg = _load_config()
        api_key = str(cfg.get("google_geolocation_api_key", "")).strip()
    if not api_key or len(access_points) < 2:
        return {"ok": False}

    try:
        payload = json.dumps(
            {"considerIp": True, "wifiAccessPoints": access_points[:20]}
        ).encode("utf-8")
        req = urllib.request.Request(
            f"https://www.googleapis.com/geolocation/v1/geolocate?key={api_key}",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=6) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        loc = data.get("location") or {}
        if "lat" in loc and "lng" in loc:
            return {
                "ok": True,
                "latitude": float(loc["lat"]),
                "longitude": float(loc["lng"]),
                "accuracy_m": round(float(data.get("accuracy") or 0), 1) or None,
            }
    except Exception:
        pass
    return {"ok": False}


def _get_winrt_geolocator() -> dict[str, Any]:
    if platform.system() != "Windows":
        return {"ok": False, "denied": False}
    ps_script = (
        "$null = [Windows.Devices.Geolocation.Geolocator, Windows.Devices.Geolocation, ContentType=WindowsRuntime]; "
        "$geo = New-Object Windows.Devices.Geolocation.Geolocator; "
        "$geo.DesiredAccuracy = [Windows.Devices.Geolocation.PositionAccuracy]::High; "
        "$op = $geo.GetGeopositionAsync(); "
        "$deadline = (Get-Date).AddSeconds(7); "
        "while (($op.Status -eq 'Started') -and ((Get-Date) -lt $deadline)) { Start-Sleep -Milliseconds 150 }; "
        "if ($op.Status -eq 'Completed') { "
        "  $p = $op.GetResults().Coordinate; "
        "  @{ ok=$true; denied=$false; lat=$p.Point.Position.Latitude; lon=$p.Point.Position.Longitude; acc=$p.Accuracy } | ConvertTo-Json -Compress "
        "} else { "
        "  @{ ok=$false; denied=($geo.LocationStatus -eq 'Disabled') } | ConvertTo-Json -Compress "
        "}"
    )
    try:
        res = subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_script],
            capture_output=True,
            text=True,
            timeout=9,
            creationflags=_NO_WINDOW,
        )
        out = res.stdout.strip()
        if res.returncode == 0 and out.startswith("{"):
            data = json.loads(out)
            if data.get("ok"):
                acc = float(data.get("acc") or 0)
                return {
                    "ok": True,
                    "denied": False,
                    "latitude": float(data["lat"]),
                    "longitude": float(data["lon"]),
                    "accuracy_m": round(acc, 1) if acc > 0 else None,
                }
            return {"ok": False, "denied": bool(data.get("denied"))}
    except Exception:
        pass
    return {"ok": False, "denied": False}


def _get_windows_geo() -> dict[str, Any]:
    winrt = _get_winrt_geolocator()
    if winrt.get("ok"):
        return winrt
    if platform.system() != "Windows":
        return {"ok": False, "denied": False}
    ps_script = (
        "Add-Type -AssemblyName System.Device; "
        "$w = New-Object System.Device.Location.GeoCoordinateWatcher([System.Device.Location.GeoPositionAccuracy]::High); "
        "$w.Start(); "
        "$limit = 0; "
        "while (($w.Status -ne 'Ready') -and ($w.Permission -ne 'Denied') -and ($limit -lt 35)) { Start-Sleep -Milliseconds 150; $limit++ }; "
        "$c = $w.Position.Location; "
        "$perm = [string]$w.Permission; "
        "$w.Stop(); "
        "if (-not $c.IsUnknown) { "
        "  @{ ok=$true; denied=$false; lat=$c.Latitude; lon=$c.Longitude; acc=$c.HorizontalAccuracy } | ConvertTo-Json -Compress "
        "} else { "
        "  @{ ok=$false; denied=($perm -eq 'Denied') } | ConvertTo-Json -Compress "
        "}"
    )
    try:
        res = subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_script],
            capture_output=True,
            text=True,
            timeout=8,
            creationflags=_NO_WINDOW,
        )
        out = res.stdout.strip()
        if res.returncode == 0 and out.startswith("{"):
            data = json.loads(out)
            if data.get("ok"):
                lat = float(data["lat"])
                lon = float(data["lon"])
                acc = float(data.get("acc") or 0)
                return {
                    "ok": True,
                    "denied": False,
                    "latitude": lat,
                    "longitude": lon,
                    "accuracy_m": round(acc, 1) if acc > 0 else None,
                }
            return {"ok": False, "denied": bool(data.get("denied") or winrt.get("denied"))}
    except Exception:
        pass
    return {"ok": False, "denied": bool(winrt.get("denied"))}


def _reverse_geocode(lat: float, lon: float) -> dict[str, str]:
    try:
        url = f"https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat={lat:.6f}&lon={lon:.6f}&accept-language=id"
        req = urllib.request.Request(url, headers={"User-Agent": "GatotBridge/1.0"})
        with urllib.request.urlopen(req, timeout=4) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        addr = data.get("address") or {}
        road = addr.get("road") or addr.get("suburb") or addr.get("village") or ""
        city = addr.get("city") or addr.get("town") or addr.get("county") or addr.get("municipality") or ""
        region = addr.get("state") or ""
        country = addr.get("country") or ""
        return {
            "city": ", ".join(p for p in (road, city) if p),
            "region": region,
            "country": country,
        }
    except Exception:
        return {}


def _get_ip_geo() -> dict[str, Any]:
    for url in ("https://ipapi.co/json/", "http://ip-api.com/json/"):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "GatotBridge/1.0"})
            with urllib.request.urlopen(req, timeout=5) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            lat = data.get("latitude") if "latitude" in data else data.get("lat")
            lon = data.get("longitude") if "longitude" in data else data.get("lon")
            if lat is not None and lon is not None:
                return {
                    "latitude": float(lat),
                    "longitude": float(lon),
                    "city": str(data.get("city") or ""),
                    "region": str(data.get("region") or data.get("regionName") or ""),
                    "country": str(data.get("country_name") or data.get("country") or ""),
                    "isp": str(data.get("org") or data.get("isp") or ""),
                    "ip": str(data.get("ip") or data.get("query") or ""),
                }
        except Exception:
            continue
    return {}


def _get_laptop_location() -> dict[str, Any]:
    wifi_info = _scan_wifi_windows()
    google_geo = _get_google_wifi_geo(wifi_info["access_points"])
    win_geo = {"ok": False, "denied": False} if google_geo.get("ok") else _get_windows_geo()
    ip_geo = _get_ip_geo()
    hint = ""

    if google_geo.get("ok"):
        lat = google_geo["latitude"]
        lon = google_geo["longitude"]
        source = "google-wifi-geolocation"
        accuracy_m = google_geo.get("accuracy_m")
        rev = _reverse_geocode(lat, lon)
        city = rev.get("city") or ip_geo.get("city", "")
        region = rev.get("region") or ip_geo.get("region", "")
        country = rev.get("country") or ip_geo.get("country", "")
    elif win_geo.get("ok"):
        lat = win_geo["latitude"]
        lon = win_geo["longitude"]
        source = "windows-location"
        accuracy_m = win_geo.get("accuracy_m")
        rev = _reverse_geocode(lat, lon)
        city = rev.get("city") or ip_geo.get("city", "")
        region = rev.get("region") or ip_geo.get("region", "")
        country = rev.get("country") or ip_geo.get("country", "")
    elif ip_geo.get("latitude") is not None and ip_geo.get("longitude") is not None:
        lat = ip_geo["latitude"]
        lon = ip_geo["longitude"]
        source = "ip-geolocation"
        accuracy_m = None
        city = ip_geo.get("city", "")
        region = ip_geo.get("region", "")
        country = ip_geo.get("country", "")
        if win_geo.get("denied"):
            hint = (
                "Izin Lokasi Windows masih mati (Denied), jadi sementara memakai lokasi IP ISP yang kurang akurat. "
                "Aktifkan Location Services di Windows atau tambahkan google_geolocation_api_key di config/api_keys.json."
            )
    else:
        raise RuntimeError("Lokasi tidak tersedia. Aktifkan Location Services di Windows atau cek koneksi internet PC.")

    return {
        "ok": True,
        "source": source,
        "latitude": round(lat, 6),
        "longitude": round(lon, 6),
        "accuracy_m": accuracy_m,
        "city": city,
        "region": region,
        "country": country,
        "isp": ip_geo.get("isp", ""),
        "ip": ip_geo.get("ip", ""),
        "wifi_ssid": wifi_info.get("connected_ssid", ""),
        "wifi_ap_count": len(wifi_info.get("access_points", [])),
        "hint": hint,
        "maps_url": f"https://www.google.com/maps?q={lat:.6f},{lon:.6f}",
        "captured_at": datetime.now(timezone.utc).isoformat(),
    }


BRIDGE_TOOL_DECLARATIONS = [
    {
        "name": "launch_gatot",
        "description": "Opens or brings to foreground the Gatot MARK XXXIX desktop application on the Windows PC.",
        "parameters": {"type": "OBJECT", "properties": {}},
    },
    {
        "name": "open_app",
        "description": "Opens any application on the Windows computer (e.g. Chrome, Notepad, Spotify, WhatsApp).",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "app_name": {"type": "STRING", "description": "Application name to open"},
            },
            "required": ["app_name"],
        },
    },
    {
        "name": "open_virtual_office",
        "description": "Starts and opens MARK Virtual Office in the PC's browser.",
        "parameters": {"type": "OBJECT", "properties": {}},
    },
    {
        "name": "web_search",
        "description": "Searches the web for current information.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "query": {"type": "STRING", "description": "Search query"},
            },
            "required": ["query"],
        },
    },
    {
        "name": "weather_report",
        "description": "Gets weather report for a city.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "city": {"type": "STRING", "description": "City name"},
            },
            "required": ["city"],
        },
    },
    {
        "name": "computer_settings",
        "description": "Controls Windows volume, brightness, mute, sleep, lock, or system settings.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "action": {"type": "STRING", "description": "Setting action (e.g. volume_up, volume_down, mute, brightness_up, lock)"},
                "value": {"type": "STRING", "description": "Optional value such as volume percentage"},
            },
            "required": ["action"],
        },
    },
    {
        "name": "file_controller",
        "description": "Lists, reads, creates, moves, or searches local files on the Windows PC.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "action": {"type": "STRING", "description": "Action: list, read, write, search, delete, create_folder"},
                "path": {"type": "STRING", "description": "File or folder path"},
                "content": {"type": "STRING", "description": "Optional text content for write"},
                "query": {"type": "STRING", "description": "Optional filename search query"},
            },
            "required": ["action"],
        },
    },
    {
        "name": "browser_control",
        "description": "Controls the browser on the PC (go_to URL, search, scroll, click, etc.).",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "action": {"type": "STRING", "description": "Browser action: go_to, search, click, scroll, close"},
                "url": {"type": "STRING", "description": "Target URL"},
                "query": {"type": "STRING", "description": "Search query"},
            },
            "required": ["action"],
        },
    },
    {
        "name": "reminder",
        "description": "Creates a Windows scheduled reminder.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "date": {"type": "STRING", "description": "Date in YYYY-MM-DD"},
                "time": {"type": "STRING", "description": "Time in HH:MM (24h)"},
                "message": {"type": "STRING", "description": "Reminder message"},
            },
            "required": ["date", "time", "message"],
        },
    },
    {
        "name": "youtube_video",
        "description": "Plays or summarizes a YouTube video on the PC.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "action": {"type": "STRING", "description": "play | summarize | get_info | trending"},
                "query": {"type": "STRING", "description": "Search query"},
                "url": {"type": "STRING", "description": "Video URL"},
            },
        },
    },
    {
        "name": "computer_control",
        "description": "Performs keyboard typing, hotkeys, or mouse actions on the PC.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "action": {"type": "STRING", "description": "type, hotkey, click, scroll, screenshot"},
                "text": {"type": "STRING", "description": "Text to type"},
                "keys": {"type": "STRING", "description": "Hotkey combo"},
            },
            "required": ["action"],
        },
    },
    {
        "name": "save_memory",
        "description": "Saves a persistent fact about the user to Gatot long-term memory.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "category": {"type": "STRING", "description": "identity | preferences | projects | relationships | wishes | notes"},
                "key": {"type": "STRING", "description": "Memory key"},
                "value": {"type": "STRING", "description": "Memory value"},
            },
            "required": ["category", "key", "value"],
        },
    },
]


def _run_local_tool(name: str, args: dict[str, Any]) -> str:
    _record_log("TOOL", f"{name}({json.dumps(args, ensure_ascii=False)})")
    if name == "save_memory":
        cat = args.get("category", "notes")
        key = args.get("key", "")
        val = args.get("value", "")
        if key and val:
            update_memory({cat: {key: {"value": val}}})
            return f"Saved memory {cat}/{key}."
        return "Ignored empty memory key/value."

    if name == "launch_gatot":
        res = _wake_gatot_desktop()
        return "Gatot desktop opened on PC." if res["status"] == "launched" else "Gatot desktop brought to foreground."

    if name == "open_app":
        from actions.open_app import open_app
        return str(open_app(parameters=args, response=None, player=_UI_REF) or f"Opened {args.get('app_name')}.")
    if name == "open_virtual_office":
        from actions.open_virtual_office import open_virtual_office
        return str(open_virtual_office(parameters=args, player=_UI_REF) or "MARK Virtual Office opened.")
    if name == "web_search":
        from actions.web_search import web_search
        return str(web_search(parameters=args, player=_UI_REF) or "Search completed.")
    if name == "weather_report":
        from actions.weather_report import weather_action
        return str(weather_action(parameters=args, player=_UI_REF) or "Weather delivered.")
    if name == "computer_settings":
        from actions.computer_settings import computer_settings
        return str(computer_settings(parameters=args, response=None, player=_UI_REF) or "Setting updated.")
    if name == "file_controller":
        from actions.file_controller import file_controller
        return str(file_controller(parameters=args, player=_UI_REF) or "File operation completed.")
    if name == "browser_control":
        from actions.browser_control import browser_control
        return str(browser_control(parameters=args, player=_UI_REF) or "Browser action completed.")
    if name == "reminder":
        from actions.reminder import reminder
        return str(reminder(parameters=args, response=None, player=_UI_REF) or "Reminder set.")
    if name == "youtube_video":
        from actions.youtube_video import youtube_video
        return str(youtube_video(parameters=args, response=None, player=_UI_REF) or "YouTube action completed.")
    if name == "computer_control":
        from actions.computer_control import computer_control
        return str(computer_control(parameters=args, player=_UI_REF) or "Computer control executed.")

    return f"Unknown tool: {name}"


def execute_remote_command(text: str, history: list[dict[str, str]] | None = None) -> dict[str, Any]:
    text = text.strip()
    if not text:
        raise ValueError("Perintah kosong.")

    _record_log("REMOTE", text)

    client = genai.Client(api_key=_get_gemini_api_key())
    mem_str = format_memory_for_prompt(load_memory())
    sys_prompt = _load_system_prompt()
    now_str = datetime.now().strftime("%A, %B %d, %Y %H:%M")

    instruction = "\n".join(
        part
        for part in [
            f"[CURRENT LOCAL PC TIME]\n{now_str}\n[MODE]\nRemote operator via Gatot Web Bridge on {socket.gethostname()}.",
            mem_str,
            sys_prompt,
        ]
        if part
    )

    contents: list[types.Content] = []
    for item in (history or [])[-8:]:
        role = "model" if item.get("role") == "assistant" else "user"
        msg = str(item.get("content", "")).strip()
        if msg:
            contents.append(types.Content(role=role, parts=[types.Part.from_text(text=msg)]))
    contents.append(types.Content(role="user", parts=[types.Part.from_text(text=text)]))

    config = types.GenerateContentConfig(
        system_instruction=instruction,
        tools=[types.Tool(function_declarations=BRIDGE_TOOL_DECLARATIONS)],
    )

    tools_used: list[dict[str, Any]] = []
    final_text = ""
    active_model = DEFAULT_TEXT_MODEL

    def _generate_with_fallback(turn_contents: list[types.Content]):
        nonlocal active_model
        last_exc: Exception | None = None
        for model_name in candidate_text_models(active_model):
            try:
                resp = client.models.generate_content(
                    model=model_name,
                    contents=turn_contents,
                    config=config,
                )
                if model_name != active_model:
                    _record_log("MODEL", f"Fallback otomatis ke {model_name}")
                active_model = model_name
                return resp
            except Exception as exc:
                last_exc = exc
                if is_model_fallback_error(exc):
                    mark_model_unavailable(model_name)
                    _record_log("MODEL", f"{model_name} limit/tidak tersedia, mencoba model lain...")
                    continue
                raise
        if last_exc is not None:
            raise last_exc
        raise RuntimeError("Semua model Gemini tidak tersedia.")

    for _ in range(4):
        response = _generate_with_fallback(contents)
        candidate = response.candidates[0] if response.candidates else None
        if not candidate or not candidate.content:
            break

        contents.append(candidate.content)
        fcs = [part.function_call for part in candidate.content.parts if part.function_call]

        if not fcs:
            final_text = "".join(part.text for part in candidate.content.parts if getattr(part, "text", None)).strip()
            break

        fn_response_parts: list[types.Part] = []
        for fc in fcs:
            args = dict(fc.args or {})
            try:
                tool_result = _run_local_tool(fc.name, args)
            except Exception as exc:
                tool_result = f"Error running {fc.name}: {exc}"
            tools_used.append({"name": fc.name, "args": args, "result": tool_result[:400]})
            fn_response_parts.append(
                types.Part.from_function_response(name=fc.name, response={"result": tool_result})
            )

        contents.append(types.Content(role="user", parts=fn_response_parts))

    if not final_text:
        final_text = "Perintah selesai dijalankan di PC."

    _record_log("GATOT", final_text[:220])
    return {
        "ok": True,
        "reply": final_text,
        "model": active_model,
        "source": "pc-bridge",
        "pc_name": socket.gethostname(),
        "tools_used": tools_used,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


class _BridgeHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        return

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()
        self.wfile.write(raw)

    def _is_authorized(self) -> bool:
        expected = get_bridge_secret()
        header = self.headers.get("Authorization", "")
        if not header.startswith("Bearer "):
            return False
        token = header[7:].strip()
        return hmac.compare_digest(token, expected)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()

    def do_GET(self) -> None:
        if not self._is_authorized():
            self._send_json(401, {"ok": False, "error": "Unauthorized"})
            return

        path = self.path.split("?", 1)[0]
        if path == "/health":
            self._send_json(
                200,
                {
                    "ok": True,
                    "pc_name": socket.gethostname(),
                    "os": f"{platform.system()} {platform.release()}",
                    "gatot_ui_attached": _UI_REF is not None,
                    "gatot_ui_open": _is_gatot_desktop_open(),
                    "model": DEFAULT_TEXT_MODEL,
                    "metrics": _collect_metrics(),
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                },
            )
            return

        if path == "/logs":
            with _LOG_LOCK:
                logs = list(_LOGS)
            self._send_json(200, {"ok": True, "logs": logs})
            return

        if path == "/screen":
            try:
                shot = _capture_screen_jpeg()
                _record_log("BRIDGE", f"Screenshot captured ({shot['width']}x{shot['height']})")
                self._send_json(200, shot)
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        if path == "/camera":
            try:
                shot = _capture_camera_jpeg()
                _record_log("BRIDGE", f"Camera photo captured ({shot['width']}x{shot['height']})")
                self._send_json(200, shot)
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        if path == "/location":
            try:
                loc = _get_laptop_location()
                _record_log("BRIDGE", f"Location checked ({loc['source']}: {loc['latitude']}, {loc['longitude']})")
                self._send_json(200, loc)
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        self._send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self) -> None:
        if not self._is_authorized():
            self._send_json(401, {"ok": False, "error": "Unauthorized"})
            return

        path = self.path.split("?", 1)[0]
        if path == "/wake":
            try:
                result = _wake_gatot_desktop()
                self._send_json(200, result)
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        if path == "/screen-record":
            try:
                length = int(self.headers.get("Content-Length", "0"))
                body = json.loads(self.rfile.read(length).decode("utf-8")) if length > 0 else {}
                duration = int(body.get("duration", 10))
                clip = _record_screen_clip(duration_sec=duration)
                _record_log("BRIDGE", f"Screen recorded ({clip['duration_sec']}s, {clip['size_kb']} KB)")
                self._send_json(200, clip)
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        if path != "/command":
            self._send_json(404, {"ok": False, "error": "Not found"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8")) if length > 0 else {}
            text = str(body.get("text", "")).strip()
            history = body.get("history") if isinstance(body.get("history"), list) else []
            result = execute_remote_command(text, history=history)
            self._send_json(200, result)
        except ValueError as exc:
            self._send_json(400, {"ok": False, "error": str(exc)})
        except Exception as exc:
            _record_log("ERR", f"Bridge command failed: {exc}")
            self._send_json(500, {"ok": False, "error": str(exc)})


def start_bridge_server(ui: Any = None, host: str = DEFAULT_HOST, port: int = DEFAULT_PORT) -> ThreadingHTTPServer | None:
    global _UI_REF, _SERVER_INSTANCE
    _UI_REF = ui
    if _SERVER_INSTANCE is not None:
        return _SERVER_INSTANCE

    get_bridge_secret()
    try:
        server = ThreadingHTTPServer((host, port), _BridgeHandler)
    except OSError as exc:
        print(f"[Bridge] Port {port} already in use or unavailable: {exc}")
        return None

    _SERVER_INSTANCE = server
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    _record_log("BRIDGE", f"Local bridge online at http://{host}:{port}")
    return server


if __name__ == "__main__":
    secret = get_bridge_secret()
    print(f"[Bridge] Starting Gatot Local Bridge on http://{DEFAULT_HOST}:{DEFAULT_PORT}")
    print(f"[Bridge] Secret token configured in config/api_keys.json (length={len(secret)})")
    srv = ThreadingHTTPServer((DEFAULT_HOST, DEFAULT_PORT), _BridgeHandler)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\n[Bridge] Stopped.")
