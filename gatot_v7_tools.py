from __future__ import annotations

import base64
import ctypes
import io
import json
import platform
import socket
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from typing import Any


def _get_monitor_rect(monitor_idx: int = 1) -> tuple[int, int, int, int]:
    try:
        import mss

        with mss.mss() as sct:
            mons = sct.monitors
            idx = monitor_idx if 0 <= monitor_idx < len(mons) else 1
            m = mons[idx]
            return (int(m["left"]), int(m["top"]), int(m["width"]), int(m["height"]))
    except Exception:
        user32 = ctypes.windll.user32
        return (0, 0, int(user32.GetSystemMetrics(0)), int(user32.GetSystemMetrics(1)))


def capture_screen_fast(
    monitor_idx: int = 1,
    quality: int = 65,
    max_width: int = 1280,
) -> dict[str, Any]:
    import mss
    from PIL import Image

    q = max(30, min(int(quality or 65), 92))
    mw = max(640, min(int(max_width or 1280), 1920))

    with mss.mss() as sct:
        mons = sct.monitors
        idx = monitor_idx if 0 <= monitor_idx < len(mons) else 1
        shot = sct.grab(mons[idx])
        img = Image.frombytes("RGB", shot.size, shot.rgb)

    if img.width > mw:
        ratio = mw / float(img.width)
        img = img.resize((mw, max(1, int(img.height * ratio))), Image.Resampling.BILINEAR)

    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=q, optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return {
        "mime": "image/jpeg",
        "width": img.width,
        "height": img.height,
        "captured_at": datetime.now(timezone.utc).isoformat(),
        "image_base64": b64,
        "quality": q,
        "monitor_idx": idx,
    }


def remote_scroll(
    x_ratio: float,
    y_ratio: float,
    delta: int = -360,
    monitor_idx: int = 1,
) -> dict[str, Any]:
    if platform.system() != "Windows":
        raise RuntimeError("remote_scroll hanya didukung di Windows.")
    left, top, width, height = _get_monitor_rect(monitor_idx)
    x = left + int(max(0.0, min(1.0, x_ratio)) * width)
    y = top + int(max(0.0, min(1.0, y_ratio)) * height)
    user32 = ctypes.windll.user32
    user32.SetCursorPos(x, y)
    # MOUSEEVENTF_WHEEL = 0x0800
    wheel_delta = max(-1200, min(1200, int(delta)))
    user32.mouse_event(0x0800, 0, 0, wheel_delta, 0)
    return {"ok": True, "x": x, "y": y, "delta": wheel_delta, "message": "Scroll terkirim."}


def remote_drag(
    start_x_ratio: float,
    start_y_ratio: float,
    end_x_ratio: float,
    end_y_ratio: float,
    monitor_idx: int = 1,
) -> dict[str, Any]:
    if platform.system() != "Windows":
        raise RuntimeError("remote_drag hanya didukung di Windows.")
    left, top, width, height = _get_monitor_rect(monitor_idx)
    sx = left + int(max(0.0, min(1.0, start_x_ratio)) * width)
    sy = top + int(max(0.0, min(1.0, start_y_ratio)) * height)
    ex = left + int(max(0.0, min(1.0, end_x_ratio)) * width)
    ey = top + int(max(0.0, min(1.0, end_y_ratio)) * height)
    user32 = ctypes.windll.user32
    user32.SetCursorPos(sx, sy)
    time.sleep(0.05)
    user32.mouse_event(0x0002, 0, 0, 0, 0)  # LEFTDOWN
    steps = 10
    for i in range(1, steps + 1):
        cx = int(sx + (ex - sx) * (i / steps))
        cy = int(sy + (ey - sy) * (i / steps))
        user32.SetCursorPos(cx, cy)
        time.sleep(0.02)
    user32.mouse_event(0x0004, 0, 0, 0, 0)  # LEFTUP
    return {
        "ok": True,
        "from": [sx, sy],
        "to": [ex, ey],
        "message": f"Drag terkirim dari ({sx},{sy}) ke ({ex},{ey}).",
    }


def _play_alarm_beeps() -> None:
    if platform.system() != "Windows":
        return
    try:
        import winsound

        for _ in range(5):
            winsound.Beep(2200, 350)
            time.sleep(0.12)
            winsound.Beep(1600, 350)
            time.sleep(0.12)
    except Exception:
        pass


def trigger_lost_mode(bridge_mod: Any, play_alarm: bool = True) -> dict[str, Any]:
    """Anti-theft Lost Mode: lock screen, sound alarm, capture webcam photo, fetch location."""
    locked = False
    if platform.system() == "Windows":
        try:
            ctypes.windll.user32.LockWorkStation()
            locked = True
        except Exception:
            locked = False

    if play_alarm:
        threading.Thread(target=_play_alarm_beeps, daemon=True).start()

    photo = None
    photo_error = None
    try:
        photo = bridge_mod._capture_camera_jpeg()
    except Exception as exc:
        photo_error = str(exc)

    location = None
    location_error = None
    try:
        location = bridge_mod._get_laptop_location()
    except Exception as exc:
        location_error = str(exc)

    return {
        "ok": True,
        "locked": locked,
        "alarm_triggered": play_alarm,
        "photo": photo,
        "photo_error": photo_error,
        "location": location,
        "location_error": location_error,
        "triggered_at": datetime.now(timezone.utc).isoformat(),
        "message": "Lost Mode aktif: layar dikunci, alarm dibunyikan, foto kamera & lokasi diambil.",
    }


class ClipboardHistoryTracker:
    def __init__(self, is_paused_fn) -> None:
        self._lock = threading.Lock()
        self._items: list[dict[str, str]] = []
        self._last_text = ""
        self._is_paused = is_paused_fn
        threading.Thread(target=self._loop, daemon=True).start()

    def _read_clipboard(self) -> str:
        if platform.system() != "Windows":
            return ""
        try:
            import tkinter as tk

            r = tk.Tk()
            r.withdraw()
            try:
                text = r.clipboard_get()
            except Exception:
                text = ""
            r.destroy()
            return str(text or "").strip()
        except Exception:
            return ""

    def _loop(self) -> None:
        while True:
            try:
                if not self._is_paused():
                    text = self._read_clipboard()
                    if text and text != self._last_text and len(text) <= 4000:
                        self._last_text = text
                        entry = {
                            "text": text[:350],
                            "ts": datetime.now(timezone.utc).isoformat(),
                        }
                        with self._lock:
                            self._items = [
                                it for it in self._items if it["text"] != entry["text"]
                            ]
                            self._items.insert(0, entry)
                            self._items = self._items[:15]
            except Exception:
                pass
            time.sleep(4.5)

    def snapshot(self) -> list[dict[str, str]]:
        with self._lock:
            return list(self._items)


def prompt_saas_login_gui(
    default_hub_url: str = "https://gatot-web.vercel.app",
) -> dict[str, Any] | None:
    """Native Tkinter Auto-Login dialog for SaaS customers when gatot_agent.json is missing."""
    if platform.system() != "Windows":
        return None
    try:
        import tkinter as tk
        from tkinter import messagebox
    except Exception:
        return None

    result: dict[str, Any] = {}

    root = tk.Tk()
    root.title("Gatot Agent Setup - Login Akun SaaS")
    root.geometry("420x340")
    root.resizable(False, False)
    root.configure(bg="#0b0e11")

    tk.Label(
        root,
        text="Hubungkan Laptop ke Gatot SaaS",
        fg="#f2f5f7",
        bg="#0b0e11",
        font=("Segoe UI", 13, "bold"),
    ).pack(pady=(16, 4))
    tk.Label(
        root,
        text="Masuk dengan email & password akun SaaS kamu.",
        fg="#a3b1bd",
        bg="#0b0e11",
        font=("Segoe UI", 9),
    ).pack(pady=(0, 12))

    frame = tk.Frame(root, bg="#0b0e11")
    frame.pack(fill="x", padx=24)

    def _add_field(label: str, default: str = "", show: str = "") -> tk.Entry:
        tk.Label(frame, text=label, fg="#f2f5f7", bg="#0b0e11", anchor="w").pack(fill="x", pady=(6, 2))
        e = tk.Entry(frame, bg="#182028", fg="#f2f5f7", insertbackground="#f2f5f7", relief="flat", show=show)
        e.insert(0, default)
        e.pack(fill="x", ipady=6)
        return e

    e_email = _add_field("Email Akun Gatot SaaS")
    e_pass = _add_field("Password", show="*")
    e_name = _add_field("Nama Laptop Ini", socket.gethostname())
    e_url = _add_field("Server Console URL", default_hub_url)

    status_var = tk.StringVar(value="")
    tk.Label(frame, textvariable=status_var, fg="#fbbf24", bg="#0b0e11", font=("Segoe UI", 9)).pack(pady=(8, 4))

    def _on_login() -> None:
        email = e_email.get().strip()
        password = e_pass.get()
        dev_name = e_name.get().strip() or socket.gethostname()
        hub = e_url.get().strip().rstrip("/") or default_hub_url
        if not email or not password:
            status_var.set("Email dan password wajib diisi.")
            return
        status_var.set("Menghubungkan ke server Gatot...")
        root.update()
        try:
            raw = json.dumps({"email": email, "password": password}).encode("utf-8")
            req = urllib.request.Request(
                f"{hub}/api/auth/login",
                data=raw,
                headers={"Content-Type": "application/json", "User-Agent": "GatotAgent/5.0"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            secret = (data.get("user") or {}).get("agentSecret", "")
            if not secret:
                raise RuntimeError("Akun tidak memiliki agentSecret.")
            result["hub_url"] = hub
            result["fleet_secret"] = secret
            result["device_name"] = dev_name
            root.destroy()
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="ignore")
            messagebox.showerror("Login Gagal", f"Server menolak login ({exc.code}): {body[:160]}")
            status_var.set("Login gagal. Periksa email & password.")
        except Exception as exc:
            messagebox.showerror("Koneksi Gagal", str(exc))
            status_var.set("Gagal menghubungi server.")

    tk.Button(
        root,
        text="Hubungkan Laptop Ini",
        command=_on_login,
        bg="#f59e0b",
        fg="#111316",
        font=("Segoe UI", 10, "bold"),
        relief="flat",
        padx=14,
        pady=8,
    ).pack(pady=10)

    root.mainloop()
    return result if result.get("fleet_secret") else None
