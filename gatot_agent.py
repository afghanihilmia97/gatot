from __future__ import annotations

import ctypes
import json
import os
import platform
import socket
import sys
import threading
import time
import traceback
import urllib.error
import urllib.request
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any

import psutil
import gatot_bridge as bridge
import gatot_v4_tools as v4
import gatot_v6_tools as v6
import gatot_v7_tools as v7


class _ActivityTracker:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._day = datetime.now().strftime("%Y-%m-%d")
        self._usage: dict[str, dict[str, Any]] = {}
        threading.Thread(target=self._loop, daemon=True).start()

    def _sample_foreground(self) -> tuple[str, str]:
        if platform.system() != "Windows":
            return ("", "")
        try:
            user32 = ctypes.windll.user32
            hwnd = user32.GetForegroundWindow()
            if not hwnd:
                return ("", "")
            length = user32.GetWindowTextLengthW(hwnd)
            buf = ctypes.create_unicode_buffer(length + 1)
            user32.GetWindowTextW(hwnd, buf, length + 1)
            title = buf.value.strip()
            pid = ctypes.c_ulong(0)
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            app_name = ""
            if pid.value:
                try:
                    app_name = psutil.Process(pid.value).name()
                except Exception:
                    app_name = f"pid-{pid.value}"
            return (app_name or "Unknown", title[:120])
        except Exception:
            return ("", "")

    def _loop(self) -> None:
        while True:
            try:
                today = datetime.now().strftime("%Y-%m-%d")
                app_name, title = self._sample_foreground()
                if app_name:
                    with self._lock:
                        if today != self._day:
                            self._day = today
                            self._usage.clear()
                        entry = self._usage.setdefault(
                            app_name,
                            {"app": app_name, "seconds": 0, "last_title": ""},
                        )
                        entry["seconds"] += 10
                        if title:
                            entry["last_title"] = title
            except Exception:
                pass
            time.sleep(10)

    def snapshot(self) -> list[dict[str, Any]]:
        with self._lock:
            items = list(self._usage.values())
        items.sort(key=lambda x: x["seconds"], reverse=True)
        return items[:12]


APP_RUN_NAME = "GatotRemoteAgent"
AGENT_VERSION = "5.0.0"
POLL_INTERVAL_SECONDS = 2.5
FAST_POLL_INTERVAL_SECONDS = 0.45
_PAUSED = False


def _start_system_tray() -> None:
    if platform.system() != "Windows":
        return
    try:
        import pystray
        from PIL import Image, ImageDraw

        img = Image.new("RGBA", (64, 64), (7, 13, 18, 255))
        draw = ImageDraw.Draw(img)
        draw.rounded_rectangle((4, 4, 60, 60), radius=12, fill=(13, 23, 31, 255), outline=(34, 193, 220, 255), width=4)
        draw.rectangle((18, 20, 46, 28), fill=(34, 193, 220, 255))
        draw.rectangle((28, 28, 36, 46), fill=(34, 193, 220, 255))

        def _toggle_pause(icon, item):
            global _PAUSED
            _PAUSED = not _PAUSED
            bridge._record_log("TRAY", "Privacy Mode ON (Remote Paused)" if _PAUSED else "Privacy Mode OFF (Remote Active)")
            icon.update_menu()

        def _open_gatot(icon, item):
            try:
                bridge._wake_gatot_desktop()
            except Exception:
                pass

        def _quit_app(icon, item):
            icon.stop()
            os._exit(0)

        menu = pystray.Menu(
            pystray.MenuItem(
                lambda _: f"Gatot Agent v{AGENT_VERSION} ({'Dijeda' if _PAUSED else 'Aktif'})",
                None,
                enabled=False,
            ),
            pystray.MenuItem(
                "Jeda Remote (Mode Privasi)",
                _toggle_pause,
                checked=lambda _: _PAUSED,
            ),
            pystray.MenuItem("Buka Gatot Desktop", _open_gatot),
            pystray.MenuItem("Keluar", _quit_app),
        )
        icon = pystray.Icon("GatotAgent", img, f"Gatot Remote Agent v{AGENT_VERSION}", menu)
        threading.Thread(target=icon.run, daemon=True).start()
    except Exception:
        pass


def _exe_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent


def _appdata_config_path() -> Path:
    appdata = os.getenv("APPDATA")
    base = Path(appdata) / "GatotAgent" if appdata else Path.home() / ".gatot_agent"
    return base / "gatot_agent.json"


def _load_or_init_agent_config() -> dict[str, Any]:
    local_cfg_path = _exe_dir() / "gatot_agent.json"
    appdata_cfg_path = _appdata_config_path()

    cfg: dict[str, Any] = {}
    target_path = appdata_cfg_path

    if local_cfg_path.exists():
        try:
            cfg = json.loads(local_cfg_path.read_text(encoding="utf-8-sig"))
            target_path = local_cfg_path
        except Exception:
            cfg = {}
    elif appdata_cfg_path.exists():
        try:
            cfg = json.loads(appdata_cfg_path.read_text(encoding="utf-8-sig"))
            target_path = appdata_cfg_path
        except Exception:
            cfg = {}

    # Fallback to repo config/api_keys.json when running from source
    repo_cfg = bridge._load_config()
    if not cfg.get("hub_url"):
        cfg["hub_url"] = os.getenv("GATOT_HUB_URL", "https://gatot-web.vercel.app").strip()
    if not cfg.get("fleet_secret"):
        cfg["fleet_secret"] = (
            os.getenv("GATOT_FLEET_SECRET", "").strip()
            or str(repo_cfg.get("bridge_secret", "")).strip()
        )
    if not cfg.get("gemini_api_key"):
        cfg["gemini_api_key"] = (
            os.getenv("GEMINI_API_KEY", "").strip()
            or str(repo_cfg.get("gemini_api_key", "")).strip()
        )
    if not cfg.get("google_geolocation_api_key"):
        cfg["google_geolocation_api_key"] = (
            os.getenv("GOOGLE_GEOLOCATION_API_KEY", "").strip()
            or str(repo_cfg.get("google_geolocation_api_key", "")).strip()
        )

    # Always keep a unique per-laptop device_key in %APPDATA% so copying the same
    # gatot_agent.json to multiple laptops never causes two laptops to share 1 ID!
    identity_path = _appdata_config_path().parent / "device_identity.json"
    identity: dict[str, str] = {}
    if identity_path.exists():
        try:
            identity = json.loads(identity_path.read_text(encoding="utf-8"))
        except Exception:
            identity = {}

    if not identity.get("device_key"):
        identity["device_key"] = f"{socket.gethostname().lower()}-{uuid.uuid4().hex[:8]}"
        identity["device_name"] = socket.gethostname()
        try:
            identity_path.parent.mkdir(parents=True, exist_ok=True)
            identity_path.write_text(json.dumps(identity, indent=2), encoding="utf-8")
        except Exception:
            pass

    cfg["device_key"] = identity["device_key"]
    cfg["device_name"] = str(cfg.get("device_name") or identity.get("device_name") or socket.gethostname()).strip()

    # Propagate API keys to environment so gatot_bridge helpers pick them up cleanly
    if cfg.get("gemini_api_key"):
        os.environ["GEMINI_API_KEY"] = str(cfg["gemini_api_key"])
    if cfg.get("google_geolocation_api_key"):
        os.environ["GOOGLE_GEOLOCATION_API_KEY"] = str(cfg["google_geolocation_api_key"])

    if not target_path.exists() and cfg.get("fleet_secret"):
        try:
            target_path.parent.mkdir(parents=True, exist_ok=True)
            save_copy = {k: v for k, v in cfg.items() if k not in ("device_key", "device_name")}
            target_path.write_text(json.dumps(save_copy, indent=2), encoding="utf-8")
        except Exception:
            pass

    return cfg


def _register_windows_startup() -> None:
    if platform.system() != "Windows":
        return
    try:
        import winreg

        if getattr(sys, "frozen", False):
            cmd = f'"{Path(sys.executable).resolve()}"'
        else:
            pythonw = _exe_dir() / ".venv" / "Scripts" / "pythonw.exe"
            if not pythonw.exists():
                pythonw = Path(sys.executable)
            cmd = f'"{pythonw}" "{Path(__file__).resolve()}"'

        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Run",
            0,
            winreg.KEY_SET_VALUE,
        ) as key:
            winreg.SetValueEx(key, APP_RUN_NAME, 0, winreg.REG_SZ, cmd)
    except Exception:
        pass


def _ensure_single_instance() -> bool:
    if platform.system() != "Windows":
        return True
    kernel32 = ctypes.windll.kernel32
    mutex = kernel32.CreateMutexW(None, False, "Global\\GatotRemoteAgent")
    if not mutex or kernel32.GetLastError() == 183:
        return False
    return True


def _http_post_json(url: str, secret: str, payload: dict[str, Any], timeout: int = 20) -> dict[str, Any]:
    raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=raw,
        headers={
            "Authorization": f"Bearer {secret}",
            "Content-Type": "application/json",
            "User-Agent": "GatotAgent/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _execute_command_job(job: dict[str, Any]) -> dict[str, Any]:
    kind = str(job.get("kind", "")).strip()
    payload = job.get("payload") if isinstance(job.get("payload"), dict) else {}

    if kind == "screen":
        monitor_idx = int(payload.get("monitor_idx", 1))
        quality = int(payload.get("quality", 68))
        max_width = int(payload.get("max_width", 1280))
        return v7.capture_screen_fast(monitor_idx=monitor_idx, quality=quality, max_width=max_width)
    if kind == "screen_record":
        duration = int(payload.get("duration", 10))
        monitor_idx = int(payload.get("monitor_idx", 1))
        return bridge._record_screen_clip(duration_sec=duration, monitor_idx=monitor_idx)
    if kind == "camera":
        return bridge._capture_camera_jpeg()
    if kind == "location":
        return bridge._get_laptop_location()
    if kind == "wake":
        return bridge._wake_gatot_desktop()
    if kind == "kill_process":
        return bridge._kill_process(int(payload.get("pid", 0)))
    if kind == "remote_click":
        return bridge._remote_click(
            float(payload.get("x_ratio", 0.5)),
            float(payload.get("y_ratio", 0.5)),
            str(payload.get("button", "left")),
            bool(payload.get("double", False)),
            int(payload.get("monitor_idx", 1)),
        )
    if kind == "remote_scroll":
        return v7.remote_scroll(
            float(payload.get("x_ratio", 0.5)),
            float(payload.get("y_ratio", 0.5)),
            int(payload.get("delta", -360)),
            int(payload.get("monitor_idx", 1)),
        )
    if kind == "remote_drag":
        return v7.remote_drag(
            float(payload.get("start_x_ratio", 0.5)),
            float(payload.get("start_y_ratio", 0.5)),
            float(payload.get("end_x_ratio", 0.5)),
            float(payload.get("end_y_ratio", 0.5)),
            int(payload.get("monitor_idx", 1)),
        )
    if kind == "lost_mode":
        return v7.trigger_lost_mode(bridge, play_alarm=bool(payload.get("play_alarm", True)))
    if kind == "power_action":
        return bridge._power_action(str(payload.get("action", "")))
    if kind == "notify_popup":
        return bridge._show_popup_message(
            str(payload.get("title", "Pesan dari Gatot")),
            str(payload.get("message", "")),
        )
    if kind == "fs_list":
        return bridge._fs_list(
            str(payload.get("root", "desktop")),
            str(payload.get("subpath", "")),
        )
    if kind == "fs_download":
        return bridge._fs_download(
            str(payload.get("root", "desktop")),
            str(payload.get("subpath", "")),
        )
    if kind == "fs_upload":
        return bridge._fs_upload(
            str(payload.get("root", "desktop")),
            str(payload.get("subpath", "")),
            str(payload.get("filename", "upload.bin")),
            str(payload.get("content_base64", "")),
        )
    if kind == "clipboard_get":
        return bridge._clipboard_get()
    if kind == "clipboard_set":
        return bridge._clipboard_set(str(payload.get("text", "")))
    if kind == "remote_keys":
        return v4.remote_keys(
            str(payload.get("text", "")),
            str(payload.get("hotkey", "")),
        )
    if kind == "media_control":
        return v4.media_control(str(payload.get("action", "")))
    if kind == "run_shell":
        return v4.run_shell_command(str(payload.get("command", "")))
    if kind == "fs_search":
        return v4.fs_search(str(payload.get("query", "")))
    if kind == "fs_backup_zip":
        return v4.fs_backup_zip(
            str(payload.get("root", "documents")),
            str(payload.get("subpath", "")),
        )
    if kind == "smart_cleanup":
        return v4.smart_cleanup()
    if kind == "wol_wake":
        return v4.send_wol(str(payload.get("mac", "")))
    if kind == "open_url":
        return v4.open_url(str(payload.get("url", "")))
    if kind == "focus_mode":
        return v4.start_focus_mode(
            int(payload.get("minutes", 25)),
            payload.get("blocked_apps") if isinstance(payload.get("blocked_apps"), list) else [],
        )
    if kind == "self_update":
        return v4.self_update_from_github()
    if kind == "rag_search":
        return v6.search_local_documents(str(payload.get("query", "")))
    if kind == "watchdog":
        return v6.start_watchdog(
            str(payload.get("process_name", "")),
            str(payload.get("label", "Tugas Panjang")),
        )
    if kind == "winget_list":
        return v6.winget_list_upgrades()
    if kind == "winget_action":
        return v6.winget_action(
            str(payload.get("mode", "upgrade")),
            str(payload.get("package_id", "")),
        )
    if kind == "command":
        text = str(payload.get("text", "")).strip()
        history = payload.get("history") if isinstance(payload.get("history"), list) else []
        return bridge.execute_remote_command(text, history=history)

    raise ValueError(f"Unsupported command kind: {kind}")


def main() -> int:
    if not _ensure_single_instance():
        return 0

    cfg = _load_or_init_agent_config()
    hub_url = str(cfg.get("hub_url") or cfg.get("server_url") or "").rstrip("/")
    fleet_secret = str(cfg.get("fleet_secret", "")).strip()
    device_key = str(cfg.get("device_key", "")).strip()
    device_name = str(cfg.get("device_name", socket.gethostname())).strip()

    if not hub_url or not fleet_secret:
        gui_cfg = v7.prompt_saas_login_gui(hub_url or "https://gatot-web.vercel.app")
        if gui_cfg:
            hub_url = gui_cfg["hub_url"].rstrip("/")
            fleet_secret = gui_cfg["fleet_secret"]
            device_name = gui_cfg["device_name"]
            try:
                cfg_out = _exe_dir() / "gatot_agent.json"
                cfg_out.write_text(
                    json.dumps(
                        {
                            "hub_url": hub_url,
                            "fleet_secret": fleet_secret,
                            "device_name": device_name,
                        },
                        indent=2,
                    ),
                    encoding="utf-8",
                )
            except Exception:
                pass
        else:
            print("[GatotAgent] hub_url atau fleet_secret belum diisi di gatot_agent.json")
            return 1

    _register_windows_startup()
    _start_system_tray()
    tracker = _ActivityTracker()
    clip_tracker = v7.ClipboardHistoryTracker(lambda: _PAUSED)
    bridge._record_log("AGENT", f"Outbound agent v{AGENT_VERSION} started for {device_name} -> {hub_url}")

    heartbeat_url = f"{hub_url}/api/agent/heartbeat"
    result_url = f"{hub_url}/api/agent/result"
    active_jobs: set[str] = set()
    active_lock = threading.Lock()
    tick_count = 0
    fast_ticks_remaining = 0
    cached_processes: list[dict[str, Any]] = []
    cached_sysinfo: dict[str, Any] = {}

    def _run_job_async(job: dict[str, Any]) -> None:
        cmd_id = str(job.get("id", ""))
        try:
            result = _execute_command_job(job)
            _http_post_json(
                result_url,
                fleet_secret,
                {"command_id": cmd_id, "status": "done", "result": result},
                timeout=30,
            )
        except Exception as job_exc:
            err_msg = str(job_exc)
            bridge._record_log("ERR", f"Job {job.get('kind')} failed: {err_msg}")
            try:
                _http_post_json(
                    result_url,
                    fleet_secret,
                    {"command_id": cmd_id, "status": "error", "error": err_msg},
                    timeout=15,
                )
            except Exception:
                pass
        finally:
            with active_lock:
                active_jobs.discard(cmd_id)

    while True:
        try:
            with bridge._LOG_LOCK:
                recent_logs = list(bridge._LOGS)[-25:]

            if tick_count % 3 == 0:
                cached_processes = bridge._get_top_processes(limit=10)
            if tick_count % 6 == 0:
                cached_sysinfo = v4.get_system_info()
            tick_count += 1

            hb_payload = {
                "device_key": device_key,
                "name": device_name,
                "os": f"{platform.system()} {platform.release()}",
                "agent_version": AGENT_VERSION,
                "paused": _PAUSED,
                "gatot_ui_open": bridge._is_gatot_desktop_open(),
                "model": bridge.DEFAULT_TEXT_MODEL,
                "metrics": bridge._collect_metrics(),
                "battery": bridge._get_battery_info(),
                "system_info": cached_sysinfo,
                "watchdog_events": v6.pop_watchdog_events(),
                "clipboard_history": clip_tracker.snapshot(),
                "processes": cached_processes,
                "activity": tracker.snapshot(),
                "logs": recent_logs,
            }

            resp = _http_post_json(heartbeat_url, fleet_secret, hb_payload, timeout=12)
            pending = [] if _PAUSED else (resp.get("pending_commands") or [])
            if pending:
                fast_ticks_remaining = 25

            for job in pending:
                cmd_id = str(job.get("id", ""))
                if not cmd_id:
                    continue
                with active_lock:
                    if cmd_id in active_jobs:
                        continue
                    active_jobs.add(cmd_id)
                threading.Thread(target=_run_job_async, args=(job,), daemon=True).start()

        except urllib.error.HTTPError as exc:
            print(f"[GatotAgent] HTTP error {exc.code}: {exc.reason}")
            time.sleep(5)
        except Exception as exc:
            print(f"[GatotAgent] Loop error: {exc}")
            traceback.print_exc()
            time.sleep(5)

        if fast_ticks_remaining > 0:
            fast_ticks_remaining -= 1
            time.sleep(FAST_POLL_INTERVAL_SECONDS)
        else:
            time.sleep(POLL_INTERVAL_SECONDS)


if __name__ == "__main__":
    raise SystemExit(main())
