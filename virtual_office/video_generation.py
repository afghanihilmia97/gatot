from __future__ import annotations

import time
from collections.abc import Callable
from pathlib import Path

from google import genai
from google.genai import types


MODEL_NAME = "veo-3.1-generate-preview"
INITIAL_SECONDS = 8
EXTENSION_SECONDS = 7
MAX_EXTENSIONS = 20
MAX_WAIT_SECONDS = 15 * 60
POLL_INTERVAL_SECONDS = 10
REQUESTED_DURATIONS = (8, 15, 30, 60, 90, 148)


class VideoGenerationError(Exception):
    """A Veo generation or download failed."""


def operation_count(requested_duration: int) -> int:
    if requested_duration not in REQUESTED_DURATIONS:
        raise ValueError("Unsupported video duration.")
    extensions = max(
        0,
        (requested_duration - INITIAL_SECONDS + EXTENSION_SECONDS - 1)
        // EXTENSION_SECONDS,
    )
    return 1 + extensions


def actual_duration(requested_duration: int) -> int:
    return INITIAL_SECONDS + (operation_count(requested_duration) - 1) * EXTENSION_SECONDS


def _wait_for_operation(
    client,
    operation,
    label: str,
    progress: Callable[[str, int], None],
    waiting_percent: int,
    completed_percent: int,
):
    deadline = time.monotonic() + MAX_WAIT_SECONDS
    last_progress_update = time.monotonic()
    progress(label, waiting_percent)
    while not operation.done:
        if time.monotonic() >= deadline:
            raise VideoGenerationError(
                f"Google Veo melewati batas waktu saat {label.lower()}. Coba lagi nanti."
            )
        time.sleep(POLL_INTERVAL_SECONDS)
        operation = client.operations.get(operation)
        if time.monotonic() - last_progress_update >= 30:
            progress(label, waiting_percent)
            last_progress_update = time.monotonic()

    if operation.error:
        raise VideoGenerationError(
            f"Google Veo gagal saat {label.lower()}. Coba prompt lain."
        )
    if not operation.response or not operation.response.generated_videos:
        raise VideoGenerationError(f"Google Veo tidak menghasilkan video saat {label.lower()}.")
    progress(label, completed_percent)
    return operation.response.generated_videos[0].video


def generate_video(
    api_key: str,
    prompt: str,
    requested_duration: int,
    aspect_ratio: str,
    output_path: Path,
    progress: Callable[[str, int], None],
) -> tuple[Path, int]:
    if requested_duration not in REQUESTED_DURATIONS:
        raise ValueError("Unsupported video duration.")
    if aspect_ratio not in {"16:9", "9:16"}:
        raise ValueError("Unsupported video aspect ratio.")

    output_path.parent.mkdir(parents=True, exist_ok=True)
    client = genai.Client(api_key=api_key)
    total_operations = operation_count(requested_duration)

    try:
        operation = client.models.generate_videos(
            model=MODEL_NAME,
            prompt=prompt,
            config=types.GenerateVideosConfig(
                number_of_videos=1,
                resolution="720p",
                aspect_ratio=aspect_ratio,
            ),
        )

        video = _wait_for_operation(
            client,
            operation,
            "Membuat klip awal",
            progress,
            1,
            5 if total_operations > 1 else 90,
        )

        for extension_number in range(1, total_operations):
            completed_extensions = extension_number - 1
            waiting_percent = int(
                5 + completed_extensions / max(total_operations - 1, 1) * 85
            )
            completed_percent = min(
                90,
                int(5 + extension_number / (total_operations - 1) * 85),
            )
            progress(
                f"Memperpanjang video ({extension_number}/{total_operations - 1})",
                waiting_percent,
            )
            operation = client.models.generate_videos(
                model=MODEL_NAME,
                video=video,
                prompt=(
                    f"{prompt.strip()}\n\n"
                    "Continue the existing video naturally from its final frame. Show the next "
                    "part of the same scene in chronological order. Preserve the same subjects, "
                    "appearance, setting, cinematic style, lighting, and camera continuity; "
                    "do not restart or repeat the opening."
                ),
                config=types.GenerateVideosConfig(
                    number_of_videos=1,
                    resolution="720p",
                ),
            )
            video = _wait_for_operation(
                client,
                operation,
                f"Memperpanjang video ({extension_number}/{total_operations - 1})",
                progress,
                waiting_percent,
                completed_percent,
            )

        progress("Mengunduh video", 95)
        client.files.download(file=video, destination=output_path)
        if not output_path.is_file() or output_path.stat().st_size == 0:
            raise VideoGenerationError("Google Veo menghasilkan file video yang kosong.")
        progress("Video siap", 100)
        return output_path, actual_duration(requested_duration)
    except VideoGenerationError:
        raise
    except Exception as exc:
        raise VideoGenerationError(
            f"Pembuatan video gagal ({type(exc).__name__}). Periksa akses Google Veo, "
            "penagihan API, dan kuota."
        ) from exc


def cleanup_video_file(path: Path) -> None:
    """Remove an incomplete or unreferenced generated video file."""
    try:
        path.unlink(missing_ok=True)
    except OSError as exc:
        raise OSError(f"Could not clean up generated video: {exc}") from exc
