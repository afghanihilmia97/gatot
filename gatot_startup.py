import platform
import subprocess
import sys
from pathlib import Path


APP_NAME = "Gatot MARK XXXIX"


def get_base_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).parent
    return Path(__file__).resolve().parent


def register_windows_startup() -> bool:
    if platform.system() != "Windows":
        return False

    try:
        import winreg

        base_dir = get_base_dir()
        pythonw = Path(sys.base_prefix) / "pythonw.exe"
        if not pythonw.exists():
            pythonw = Path(sys.executable)
        command = f'"{pythonw}" "{base_dir / "gatot_hotkey.pyw"}"'

        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Run",
            0,
            winreg.KEY_SET_VALUE,
        ) as key:
            winreg.SetValueEx(key, APP_NAME, 0, winreg.REG_SZ, command)
        return True
    except Exception as exc:
        print(f"[Startup] Could not register Windows startup: {exc}")
        return False


def unregister_windows_startup() -> bool:
    if platform.system() != "Windows":
        return False

    try:
        import winreg

        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Run",
            0,
            winreg.KEY_SET_VALUE,
        ) as key:
            winreg.DeleteValue(key, APP_NAME)
        return True
    except FileNotFoundError:
        return True
    except Exception as exc:
        print(f"[Startup] Could not remove Windows startup: {exc}")
        return False


def is_windows_startup_registered() -> bool:
    if platform.system() != "Windows":
        return False

    try:
        import winreg

        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Run",
            0,
            winreg.KEY_QUERY_VALUE,
        ) as key:
            winreg.QueryValueEx(key, APP_NAME)
        return True
    except (FileNotFoundError, OSError):
        return False


def wake_gatot() -> None:
    base_dir = get_base_dir()
    pythonw = Path(sys.base_prefix) / "pythonw.exe"
    if not pythonw.exists():
        pythonw = Path(sys.executable)
    subprocess.Popen(
        [str(pythonw), str(base_dir / "main.py"), "--wake"],
        cwd=str(base_dir),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Use --register, --unregister, or --wake")
    elif sys.argv[1] == "--register":
        print("Registered" if register_windows_startup() else "Registration failed")
    elif sys.argv[1] == "--unregister":
        print("Removed" if unregister_windows_startup() else "Removal failed")
    elif sys.argv[1] == "--wake":
        wake_gatot()
