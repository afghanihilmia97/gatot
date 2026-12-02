import ctypes
import ctypes.wintypes
import platform
import subprocess
import sys
import time
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parent
APP_NAME = "Gatot MARK XXXIX"


def launch_gatot() -> None:
    user32 = ctypes.windll.user32
    hwnd = user32.FindWindowW(None, "Gatot — MARK XXXIX")
    if hwnd:
        user32.ShowWindow(hwnd, 9)
        user32.SetForegroundWindow(hwnd)
        return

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
        creationflags=subprocess.CREATE_NO_WINDOW,
    )


def main() -> int:
    if platform.system() != "Windows":
        return 1

    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32

    mutex = kernel32.CreateMutexW(None, False, "Global\\GatotHotkeyListener")
    if not mutex or kernel32.GetLastError() == 183:
        return 0

    try:
        from gatot_bridge import start_bridge_server
        start_bridge_server()
    except Exception:
        pass

    launch_gatot()

    hwnd = user32.CreateWindowExW(
        0, "STATIC", APP_NAME, 0,
        0, 0, 0, 0, 0, 0, 0, None
    )
    if not hwnd:
        return 1

    MOD_ALT = 0x0001
    MOD_CONTROL = 0x0002
    VK_G = 0x47
    if not user32.RegisterHotKey(hwnd, 1, MOD_ALT | MOD_CONTROL, VK_G):
        return 1

    msg = ctypes.wintypes.MSG()
    last_activation = 0.0
    while user32.GetMessageW(ctypes.byref(msg), 0, 0, 0) != 0:
        if msg.message == 0x0312 and msg.wParam == 1:
            now = time.monotonic()
            if now - last_activation >= 1.5:
                last_activation = now
                launch_gatot()
        user32.TranslateMessage(ctypes.byref(msg))
        user32.DispatchMessageW(ctypes.byref(msg))

    user32.UnregisterHotKey(hwnd, 1)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
