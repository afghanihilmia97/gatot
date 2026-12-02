from __future__ import annotations

import time
from google import genai
from google.genai import types

DEFAULT_TEXT_MODEL = "gemini-4-carbon"
DEFAULT_LIVE_MODEL = "models/gemini-3.8-live"

TEXT_MODEL_FALLBACKS: tuple[str, ...] = (
    "gemini-4-carbon",
    "gemini-4-neon",
    "gemini-4-hydrogen",
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
)

LIVE_MODEL_FALLBACKS: tuple[str, ...] = (
    "models/gemini-3.8-live",
    "models/gemini-3.1-flash-live-preview",
    "models/gemini-2.5-flash-native-audio-preview-12-2025",
)

_MODEL_COOLDOWN_UNTIL: dict[str, float] = {}
_COOLDOWN_SECONDS = 600.0


def is_model_fallback_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    markers = (
        "429",
        "resource_exhausted",
        "quota",
        "limit: 0",
        "404",
        "not_found",
        "not found",
        "503",
        "unavailable",
        "permission_denied",
        "403",
    )
    return any(m in msg for m in markers)


def mark_model_unavailable(model_name: str, cooldown: float = _COOLDOWN_SECONDS) -> None:
    _MODEL_COOLDOWN_UNTIL[model_name] = time.monotonic() + cooldown


def candidate_text_models(preferred: str = DEFAULT_TEXT_MODEL) -> list[str]:
    ordered: list[str] = []
    for m in (preferred, *TEXT_MODEL_FALLBACKS):
        if m and m not in ordered:
            ordered.append(m)

    now = time.monotonic()
    active = [m for m in ordered if _MODEL_COOLDOWN_UNTIL.get(m, 0.0) <= now]
    return active or ordered


class GeminiModel:
    def __init__(self, api_key: str, model_name: str = DEFAULT_TEXT_MODEL, system_instruction: str = None):
        self.client = genai.Client(api_key=api_key)
        self.model_name = model_name
        self.system_instruction = system_instruction
        self.last_used_model = model_name

    def generate_content(self, contents):
        last_exc: Exception | None = None
        for model in candidate_text_models(self.model_name):
            kwargs = {
                "model": model,
                "contents": contents,
            }
            if self.system_instruction:
                kwargs["config"] = types.GenerateContentConfig(
                    system_instruction=self.system_instruction
                )
            try:
                response = self.client.models.generate_content(**kwargs)
                self.last_used_model = model
                return response
            except Exception as exc:
                last_exc = exc
                if is_model_fallback_error(exc):
                    mark_model_unavailable(model)
                    print(f"[Gemini] Model {model} tidak tersedia/limit, beralih ke model berikutnya...")
                    continue
                raise

        if last_exc is not None:
            raise last_exc
        raise RuntimeError("Tidak ada model Gemini yang tersedia.")
