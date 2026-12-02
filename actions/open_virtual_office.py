from __future__ import annotations

import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path


def _project_root() -> Path:
    return Path(__file__).resolve().parent.parent


def _office_url() -> str:
    try:
        port = int(os.environ.get("MARK_OFFICE_PORT", "8765"))
    except ValueError as exc:
        raise RuntimeError("MARK_OFFICE_PORT must be a valid port number.") from exc
    if not 1 <= port <= 65535:
        raise RuntimeError("MARK_OFFICE_PORT must be between 1 and 65535.")
    return f"http://127.0.0.1:{port}"


def _office_is_running(url: str) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=1) as response:
            return response.status == 200 and b"MARK" in response.read(4096)
    except (urllib.error.URLError, TimeoutError, OSError):
        return False


def open_virtual_office(parameters: dict | None = None, player=None) -> str:
    """Start MARK Virtual Office if needed, then open it in the default browser."""
    url = _office_url()

    if not _office_is_running(url):
        root = _project_root()
        if not (root / "virtual_office" / "__main__.py").is_file():
            raise RuntimeError("MARK Virtual Office files were not found next to the MARK application.")

        try:
            process = subprocess.Popen(
                [sys.executable, "-m", "virtual_office"],
                cwd=str(root),
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                close_fds=True,
            )
        except OSError as exc:
            raise RuntimeError(f"Could not start MARK Virtual Office: {exc}") from exc

        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            if _office_is_running(url):
                break
            if process.poll() is not None:
                if _office_is_running(url):
                    break
                raise RuntimeError(
                    "MARK Virtual Office stopped before it was ready. "
                    "Check the configured port and Python environment."
                )
            time.sleep(0.2)
        else:
            raise RuntimeError(
                f"MARK Virtual Office did not start within 10 seconds at {url}."
            )

    try:
        opened = webbrowser.open(url, new=2)
    except webbrowser.Error as exc:
        raise RuntimeError(f"Could not open a browser for MARK Virtual Office: {exc}") from exc
    if not opened:
        raise RuntimeError(
            f"MARK Virtual Office is running at {url}, but no browser could be opened."
        )

    return (
        f"MARK Virtual Office is open at {url}. "
        "The first account creates the workspace; share its invite code with teammates."
    )
