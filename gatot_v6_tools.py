from __future__ import annotations

import os
import platform
import re
import subprocess
import threading
import time
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any

import psutil

import gatot_bridge as bridge

_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0) if platform.system() == "Windows" else 0
_WATCHDOG_LOCK = threading.Lock()
_WATCHDOG_EVENTS: list[str] = []


def _extract_text_from_file(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in (".txt", ".md", ".csv", ".json", ".py", ".js", ".ts", ".log", ".yaml", ".yml"):
        return path.read_text(encoding="utf-8", errors="ignore")[:30000]
    if ext == ".docx":
        try:
            with zipfile.ZipFile(path) as zf:
                xml_bytes = zf.read("word/document.xml")
            root = ET.fromstring(xml_bytes)
            texts = [elem.text for elem in root.iter() if elem.text]
            return " ".join(texts)[:30000]
        except Exception:
            return ""
    if ext == ".pdf":
        try:
            from pypdf import PdfReader

            reader = PdfReader(str(path))
            return "\n".join((p.extract_text() or "") for p in reader.pages[:15])[:30000]
        except Exception:
            return ""
    return ""


def search_local_documents(query: str, max_results: int = 5) -> dict[str, Any]:
    q = (query or "").strip()
    if len(q) < 2:
        raise ValueError("Pertanyaan pencarian minimal 2 karakter.")

    terms = [t.lower() for t in re.findall(r"[a-zA-Z0-9_]{2,}", q)]
    if not terms:
        terms = [q.lower()]

    home = Path.home()
    roots = [home / "Documents", home / "Desktop"]
    allowed_exts = {".txt", ".md", ".csv", ".json", ".docx", ".pdf", ".py", ".log"}
    scored: list[tuple[int, str, str]] = []
    files_scanned = 0

    for root in roots:
        if not root.exists():
            continue
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [
                d for d in dirnames if d.lower() not in ("node_modules", ".git", ".venv", "__pycache__")
            ]
            if len(Path(dirpath).relative_to(root).parts) > 3:
                dirnames[:] = []
                continue
            for fname in filenames:
                fpath = Path(dirpath) / fname
                if fpath.suffix.lower() not in allowed_exts:
                    continue
                try:
                    if fpath.stat().st_size > 3_000_000:
                        continue
                except OSError:
                    continue
                files_scanned += 1
                if files_scanned > 160:
                    break
                text = _extract_text_from_file(fpath)
                if not text:
                    continue
                lower = text.lower()
                fname_lower = fname.lower()
                score = sum(lower.count(t) for t in terms) + sum(5 for t in terms if t in fname_lower)
                if score > 0:
                    # Extract best matching window
                    first_pos = min((lower.find(t) for t in terms if t in lower), default=0)
                    start = max(0, first_pos - 220)
                    excerpt = text[start : start + 900].strip()
                    scored.append((score, str(fpath), excerpt))

    scored.sort(key=lambda x: x[0], reverse=True)
    top = [
        {"file": path, "name": Path(path).name, "score": sc, "excerpt": exc}
        for sc, path, exc in scored[:max_results]
    ]
    bridge._record_log("RAG", f"Searched {files_scanned} docs for '{q[:40]}' -> {len(top)} hits")
    return {"ok": True, "query": q, "files_scanned": files_scanned, "matches": top}


def start_watchdog(process_name: str = "", label: str = "Tugas Panjang") -> dict[str, Any]:
    target = (process_name or "").strip().lower()
    lbl = (label or target or "Proses Laptop").strip()[:80]

    def _worker():
        low_cpu_streak = 0
        for _ in range(180):  # up to ~15 minutes
            time.sleep(5)
            if target:
                still_alive = False
                for proc in psutil.process_iter(["name"]):
                    try:
                        if target in str(proc.info.get("name") or "").lower():
                            still_alive = True
                            break
                    except Exception:
                        continue
                if not still_alive:
                    msg = f"Watchdog selesai: proses '{target}' ({lbl}) sudah berhenti/selesai."
                    with _WATCHDOG_LOCK:
                        _WATCHDOG_EVENTS.append(msg)
                    bridge._record_log("WATCHDOG", msg)
                    bridge._show_popup_message("Gatot Watchdog Selesai", msg)
                    return
            else:
                cpu = psutil.cpu_percent(interval=1)
                if cpu < 8.0:
                    low_cpu_streak += 1
                    if low_cpu_streak >= 3:
                        msg = f"Watchdog selesai: CPU laptop sudah tenang ({cpu}%) untuk '{lbl}'."
                        with _WATCHDOG_LOCK:
                            _WATCHDOG_EVENTS.append(msg)
                        bridge._record_log("WATCHDOG", msg)
                        bridge._show_popup_message("Gatot Watchdog Selesai", msg)
                        return
                else:
                    low_cpu_streak = 0

    threading.Thread(target=_worker, daemon=True).start()
    bridge._record_log("WATCHDOG", f"Started watchdog for '{lbl}'")
    return {
        "ok": True,
        "message": f"Watchdog aktif memantau '{lbl}'. Notifikasi akan dikirim saat selesai.",
    }


def pop_watchdog_events() -> list[str]:
    with _WATCHDOG_LOCK:
        events = list(_WATCHDOG_EVENTS)
        _WATCHDOG_EVENTS.clear()
    return events


def winget_list_upgrades() -> dict[str, Any]:
    if platform.system() != "Windows":
        raise RuntimeError("Winget hanya tersedia di Windows.")
    res = subprocess.run(
        ["winget", "upgrade", "--accept-source-agreements"],
        capture_output=True,
        text=True,
        timeout=25,
        creationflags=_NO_WINDOW,
    )
    lines = [ln.rstrip() for ln in (res.stdout or "").splitlines() if ln.strip()]
    packages: list[dict[str, str]] = []
    started = False
    for ln in lines:
        if set(ln.strip()) <= {"-"} and len(ln.strip()) > 10:
            started = True
            continue
        if not started:
            continue
        if "upgrades available" in ln.lower():
            break
        parts = re.split(r"\s{2,}", ln.strip())
        if len(parts) >= 4:
            packages.append(
                {
                    "name": parts[0],
                    "id": parts[1],
                    "version": parts[2],
                    "available": parts[3],
                }
            )
    return {"ok": True, "packages": packages[:20], "raw_count": len(packages)}


def winget_action(mode: str, package_id: str) -> dict[str, Any]:
    if platform.system() != "Windows":
        raise RuntimeError("Winget hanya tersedia di Windows.")
    pkg = (package_id or "").strip()
    if not pkg or not re.match(r"^[A-Za-z0-9._-]+$", pkg):
        raise ValueError("ID paket winget tidak valid (contoh: VideoLAN.VLC atau Microsoft.VisualStudioCode).")
    cmd_mode = "install" if mode == "install" else "upgrade"
    res = subprocess.run(
        [
            "winget",
            cmd_mode,
            "--id",
            pkg,
            "-e",
            "--silent",
            "--accept-package-agreements",
            "--accept-source-agreements",
        ],
        capture_output=True,
        text=True,
        timeout=90,
        creationflags=_NO_WINDOW,
    )
    bridge._record_log("WINGET", f"{cmd_mode} {pkg} -> exit {res.returncode}")
    if res.returncode != 0:
        err = (res.stderr or res.stdout or "").strip()[-400:]
        raise RuntimeError(f"Winget {cmd_mode} gagal (exit {res.returncode}): {err}")
    return {"ok": True, "message": f"Berhasil {cmd_mode} paket {pkg} di laptop."}
