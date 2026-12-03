from __future__ import annotations

import base64
import ctypes
import hashlib
import io
import json
import os
import platform
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import uuid
import webbrowser
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import mss
import psutil

import gatot_bridge as bridge

_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0) if platform.system() == "Windows" else 0
_FOCUS_LOCK = threading.Lock()
_FOCUS_STATE: dict[str, Any] = {"active": False, "ends_at": 0.0, "blocked": []}


def _get_local_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


def _get_mac_address() -> str:
    node = uuid.getnode()
    return ":".join(f"{(node >> ele) & 0xFF:02X}" for ele in range(40, -1, -8))


def get_system_info() -> dict[str, Any]:
    disks: list[dict[str, Any]] = []
    for part in psutil.disk_partitions(all=False):
        try:
            usage = psutil.disk_usage(part.mountpoint)
            disks.append(
                {
                    "mount": part.mountpoint,
                    "total_gb": round(usage.total / (1024**3), 1),
                    "free_gb": round(usage.free / (1024**3), 1),
                    "used_pct": round(usage.percent, 1),
                }
            )
        except Exception:
            continue

    uptime_hours = round((time.time() - psutil.boot_time()) / 3600.0, 1)
    ram_total_gb = round(psutil.virtual_memory().total / (1024**3), 1)

    monitor_count = 1
    try:
        with mss.mss() as sct:
            monitor_count = max(1, len(sct.monitors) - 1)
    except Exception:
        pass

    wifi_ssid = ""
    try:
        wifi_ssid = bridge._scan_wifi_windows().get("connected_ssid", "")
    except Exception:
        pass

    with _FOCUS_LOCK:
        focus_active = bool(_FOCUS_STATE["active"] and time.time() < _FOCUS_STATE["ends_at"])
        focus_remaining_min = (
            max(0, int(round((_FOCUS_STATE["ends_at"] - time.time()) / 60.0)))
            if focus_active
            else 0
        )

    return {
        "cpu_name": platform.processor() or "Unknown CPU",
        "ram_total_gb": ram_total_gb,
        "uptime_hours": uptime_hours,
        "local_ip": _get_local_ip(),
        "mac_address": _get_mac_address(),
        "wifi_ssid": wifi_ssid,
        "monitor_count": monitor_count,
        "disks": disks[:6],
        "focus_active": focus_active,
        "focus_remaining_min": focus_remaining_min,
    }


def _vk_tap(vk: int) -> None:
    user32 = ctypes.windll.user32
    user32.keybd_event(vk, 0, 0, 0)
    time.sleep(0.02)
    user32.keybd_event(vk, 0, 2, 0)


def _vk_combo(vks: list[int]) -> None:
    user32 = ctypes.windll.user32
    for vk in vks:
        user32.keybd_event(vk, 0, 0, 0)
        time.sleep(0.02)
    for vk in reversed(vks):
        user32.keybd_event(vk, 0, 2, 0)
        time.sleep(0.02)


_HOTKEY_MAP: dict[str, list[int]] = {
    "alt+tab": [0x12, 0x09],
    "win+d": [0x5B, 0x44],
    "ctrl+s": [0x11, 0x53],
    "ctrl+c": [0x11, 0x43],
    "ctrl+v": [0x11, 0x56],
    "enter": [0x0D],
    "esc": [0x1B],
    "backspace": [0x08],
    "left": [0x25],
    "right": [0x27],
}


def remote_keys(text: str = "", hotkey: str = "") -> dict[str, Any]:
    if platform.system() != "Windows":
        raise RuntimeError("Remote keyboard hanya didukung di Windows.")

    hk = (hotkey or "").strip().lower()
    if hk:
        if hk not in _HOTKEY_MAP:
            raise ValueError(f"Shortcut tidak dikenal: {hotkey}")
        _vk_combo(_HOTKEY_MAP[hk])
        bridge._record_log("KEYS", f"Hotkey sent: {hk}")
        return {"ok": True, "message": f"Shortcut {hk} terkirim ke laptop."}

    clean = str(text or "")[:1000]
    if not clean:
        raise ValueError("Teks atau shortcut wajib diisi.")

    # Use clipboard + Ctrl+V for reliable Unicode typing on Windows
    bridge._clipboard_set(clean)
    time.sleep(0.05)
    _vk_combo([0x11, 0x56])
    bridge._record_log("KEYS", f"Typed {len(clean)} chars remotely")
    return {"ok": True, "message": f"Teks ({len(clean)} karakter) diketikkan ke laptop."}


def media_control(action: str) -> dict[str, Any]:
    if platform.system() != "Windows":
        raise RuntimeError("Kontrol media hanya didukung di Windows.")
    vk_map = {
        "play_pause": 0xB3,
        "next": 0xB0,
        "prev": 0xB1,
        "vol_up": 0xAF,
        "vol_down": 0xAE,
        "mute": 0xAD,
        "slide_next": 0x27,
        "slide_prev": 0x25,
    }
    act = (action or "").strip().lower()
    if act not in vk_map:
        raise ValueError(f"Aksi media tidak dikenal: {action}")
    repeats = 3 if act in ("vol_up", "vol_down") else 1
    for _ in range(repeats):
        _vk_tap(vk_map[act])
        time.sleep(0.03)
    bridge._record_log("MEDIA", f"Media action: {act}")
    return {"ok": True, "action": act, "message": f"Kontrol media '{act}' dijalankan."}


def run_shell_command(command: str) -> dict[str, Any]:
    cmd = (command or "").strip()
    if not cmd:
        raise ValueError("Perintah PowerShell kosong.")
    res = subprocess.run(
        ["powershell", "-NoProfile", "-Command", cmd],
        capture_output=True,
        text=True,
        timeout=15,
        creationflags=_NO_WINDOW,
    )
    stdout = (res.stdout or "")[:3500]
    stderr = (res.stderr or "")[:1500]
    bridge._record_log("SHELL", f"Ran command (exit={res.returncode}): {cmd[:80]}")
    return {
        "ok": True,
        "exit_code": res.returncode,
        "stdout": stdout,
        "stderr": stderr,
    }


def fs_search(query: str) -> dict[str, Any]:
    q = (query or "").strip().lower()
    if len(q) < 2:
        raise ValueError("Kata kunci pencarian minimal 2 karakter.")
    home = Path.home()
    roots = [
        ("desktop", home / "Desktop"),
        ("documents", home / "Documents"),
        ("downloads", home / "Downloads"),
    ]
    matches: list[dict[str, Any]] = []
    for root_name, root_path in roots:
        if not root_path.exists():
            continue
        for dirpath, dirnames, filenames in os.walk(root_path):
            # Keep traversal snappy by skipping deep build/cache folders
            dirnames[:] = [
                d for d in dirnames if d.lower() not in ("node_modules", ".git", ".venv", "__pycache__")
            ]
            rel_depth = len(Path(dirpath).relative_to(root_path).parts)
            if rel_depth > 4:
                dirnames[:] = []
                continue
            for fname in filenames:
                if q in fname.lower():
                    fpath = Path(dirpath) / fname
                    try:
                        size = fpath.stat().st_size
                        rel = str(fpath.relative_to(root_path)).replace("\\", "/")
                        matches.append(
                            {
                                "root": root_name,
                                "name": fname,
                                "path": rel,
                                "size": size,
                            }
                        )
                    except OSError:
                        continue
                    if len(matches) >= 40:
                        return {"ok": True, "query": query, "matches": matches}
    return {"ok": True, "query": query, "matches": matches}


def fs_backup_zip(root_name: str = "documents", subpath: str = "") -> dict[str, Any]:
    _, target = bridge._resolve_safe_dir(root_name, subpath)
    if not target.exists() or not target.is_dir():
        raise FileNotFoundError("Folder backup tidak ditemukan.")

    buf = io.BytesIO()
    total_raw = 0
    file_count = 0
    max_raw = 2_200_000

    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for item in sorted(target.iterdir(), key=lambda p: p.stat().st_mtime if p.exists() else 0, reverse=True):
            if not item.is_file():
                continue
            try:
                sz = item.stat().st_size
                if sz > 1_500_000 or total_raw + sz > max_raw:
                    continue
                zf.write(item, arcname=item.name)
                total_raw += sz
                file_count += 1
                if file_count >= 40:
                    break
            except OSError:
                continue

    if file_count == 0:
        raise ValueError("Tidak ada file (<= 1.5 MB) di folder ini untuk di-backup.")

    raw_zip = buf.getvalue()
    b64 = base64.b64encode(raw_zip).decode("ascii")
    zip_name = f"backup-{root_name}-{datetime.now().strftime('%Y%m%d-%H%M')}.zip"
    bridge._record_log("BACKUP", f"Zipped {file_count} files ({round(len(raw_zip)/1024,1)} KB)")
    return {
        "ok": True,
        "name": zip_name,
        "file_count": file_count,
        "size": len(raw_zip),
        "content_base64": b64,
    }


def smart_cleanup() -> dict[str, Any]:
    temp_dir = Path(tempfile.gettempdir())
    freed_bytes = 0
    removed_count = 0

    for item in temp_dir.iterdir():
        try:
            if item.is_file() or item.is_symlink():
                sz = item.stat().st_size
                item.unlink(missing_ok=True)
                freed_bytes += sz
                removed_count += 1
            elif item.is_dir():
                dir_sz = sum(f.stat().st_size for f in item.rglob("*") if f.is_file())
                shutil.rmtree(item, ignore_errors=False)
                freed_bytes += dir_sz
                removed_count += 1
        except Exception:
            continue

    if platform.system() == "Windows":
        try:
            # SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND
            ctypes.windll.shell32.SHEmptyRecycleBinW(None, None, 0x0007)
        except Exception:
            pass

    freed_mb = round(freed_bytes / (1024 * 1024), 2)
    bridge._record_log("CLEANUP", f"Freed {freed_mb} MB ({removed_count} items)")
    return {
        "ok": True,
        "freed_mb": freed_mb,
        "removed_count": removed_count,
        "message": f"Pembersihan selesai: {removed_count} item dihapus, sekitar {freed_mb} MB dibebaskan + Recycle Bin dikosongkan.",
    }


def send_wol(mac_address: str) -> dict[str, Any]:
    cleaned = "".join(c for c in (mac_address or "") if c in "0123456789abcdefABCDEF")
    if len(cleaned) != 12:
        raise ValueError("Format MAC address tidak valid (contoh: AA:BB:CC:DD:EE:FF).")
    mac_bytes = bytes.fromhex(cleaned)
    packet = b"\xff" * 6 + mac_bytes * 16
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        sock.sendto(packet, ("255.255.255.255", 9))
    bridge._record_log("WOL", f"Magic packet sent to {mac_address}")
    return {"ok": True, "mac": mac_address, "message": f"Paket Wake-on-LAN dikirim ke {mac_address}."}


def open_url(url: str) -> dict[str, Any]:
    clean = (url or "").strip()
    if not (clean.startswith("http://") or clean.startswith("https://")):
        clean = "https://" + clean
    webbrowser.open(clean)
    bridge._record_log("URL", f"Opened URL: {clean[:100]}")
    return {"ok": True, "url": clean, "message": f"Link dibuka di browser laptop: {clean}"}


def start_focus_mode(minutes: int = 25, blocked_apps: list[str] | None = None) -> dict[str, Any]:
    mins = max(1, min(int(minutes or 25), 180))
    blocked = [str(a).strip().lower() for a in (blocked_apps or []) if str(a).strip()]
    ends_at = time.time() + mins * 60

    with _FOCUS_LOCK:
        _FOCUS_STATE["active"] = True
        _FOCUS_STATE["ends_at"] = ends_at
        _FOCUS_STATE["blocked"] = blocked

    def _focus_worker(end_ts: float, block_list: list[str]):
        while time.time() < end_ts:
            with _FOCUS_LOCK:
                if not _FOCUS_STATE["active"] or _FOCUS_STATE["ends_at"] != end_ts:
                    return
            if block_list:
                for proc in psutil.process_iter(["pid", "name"]):
                    try:
                        pname = str(proc.info.get("name") or "").lower()
                        if any(b in pname for b in block_list) and pname not in bridge._PROTECTED_PROCS:
                            proc.terminate()
                    except Exception:
                        continue
            time.sleep(8)
        with _FOCUS_LOCK:
            if _FOCUS_STATE["ends_at"] == end_ts:
                _FOCUS_STATE["active"] = False
        bridge._show_popup_message(
            "Sesi Fokus Selesai",
            f"Mantap! Sesi fokus {mins} menit telah selesai. Kamu boleh istirahat sejenak.",
        )

    threading.Thread(target=_focus_worker, args=(ends_at, blocked), daemon=True).start()
    bridge._show_popup_message(
        "Mode Fokus Aktif",
        f"Mode fokus {mins} menit dimulai dari Gatot Remote.",
    )
    bridge._record_log("FOCUS", f"Focus mode started for {mins} min")
    return {
        "ok": True,
        "minutes": mins,
        "blocked": blocked,
        "message": f"Mode Fokus aktif selama {mins} menit.",
    }


def self_update_from_github(repo: str = "afghanihilmia97/gatot") -> dict[str, Any]:
    if not getattr(sys, "frozen", False):
        raise RuntimeError(
            "OTA Update hanya berlaku saat berjalan sebagai GatotAgent.exe (bukan mode script Python)."
        )

    api_url = f"https://api.github.com/repos/{repo}/releases/latest"
    req = urllib.request.Request(
        api_url,
        headers={"Accept": "application/vnd.github+json", "User-Agent": "GatotAgent/3.1"},
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        rel = json.loads(resp.read().decode("utf-8"))

    tag = str(rel.get("tag_name") or "").strip()
    assets = rel.get("assets") or []
    exe_asset = next((a for a in assets if str(a.get("name", "")).lower() == "gatotagent.exe"), None)
    sha_asset = next((a for a in assets if str(a.get("name", "")).lower() == "gatotagent.exe.sha256"), None)

    if not exe_asset or not sha_asset:
        raise RuntimeError(
            "Release terbaru di GitHub belum menyertakan file GatotAgent.exe dan GatotAgent.exe.sha256."
        )

    sha_req = urllib.request.Request(sha_asset["browser_download_url"], headers={"User-Agent": "GatotAgent/3.1"})
    with urllib.request.urlopen(sha_req, timeout=20) as resp:
        expected_sha = resp.read().decode("utf-8").strip().split()[0].lower()

    if len(expected_sha) != 64:
        raise RuntimeError("Format file GatotAgent.exe.sha256 tidak valid.")

    tmp_dir = Path(tempfile.gettempdir())
    new_exe = tmp_dir / f"GatotAgent_update_{int(time.time())}.exe"
    exe_req = urllib.request.Request(exe_asset["browser_download_url"], headers={"User-Agent": "GatotAgent/3.1"})
    hasher = hashlib.sha256()
    with urllib.request.urlopen(exe_req, timeout=120) as resp, new_exe.open("wb") as out:
        while True:
            chunk = resp.read(65536)
            if not chunk:
                break
            hasher.update(chunk)
            out.write(chunk)

    actual_sha = hasher.hexdigest().lower()
    if actual_sha != expected_sha:
        new_exe.unlink(missing_ok=True)
        raise RuntimeError("Verifikasi SHA-256 gagal! Update dibatalkan demi keamanan.")

    current_exe = Path(sys.executable).resolve()
    bat_path = tmp_dir / f"gatot_swap_{int(time.time())}.bat"
    bat_content = (
        "@echo off\r\n"
        "ping 127.0.0.1 -n 4 >nul\r\n"
        f'move /Y "{new_exe}" "{current_exe}" >nul\r\n'
        f'start "" "{current_exe}"\r\n'
        f'del "%~f0"\r\n'
    )
    bat_path.write_text(bat_content, encoding="utf-8")

    def _swap_and_exit():
        time.sleep(1.5)
        subprocess.Popen(
            ["cmd.exe", "/c", str(bat_path)],
            creationflags=subprocess.DETACHED_PROCESS | subprocess.CREATE_NO_WINDOW,
        )
        os._exit(0)

    threading.Thread(target=_swap_and_exit, daemon=True).start()
    bridge._record_log("UPDATE", f"Verified SHA-256 and updating to {tag}")
    return {
        "ok": True,
        "version": tag,
        "sha256": actual_sha[:16],
        "message": f"Update ke {tag} terverifikasi SHA-256. GatotAgent sedang restart otomatis...",
    }
