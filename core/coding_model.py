import json
import os
import sys
from pathlib import Path

from core.gemini_model import GeminiModel
from core.qwen_model import DEFAULT_MODEL as QWEN_MODEL
from core.qwen_model import QwenModel


def _get_base_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).parent
    return Path(__file__).resolve().parent.parent


API_CONFIG_PATH = _get_base_dir() / "config" / "api_keys.json"


def get_qwen_api_key() -> str | None:
    environment_key = os.getenv("QWEN_API_KEY", "").strip()
    if environment_key:
        return environment_key

    if not API_CONFIG_PATH.exists():
        return None
    try:
        data = json.loads(API_CONFIG_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise RuntimeError(f"Could not read Qwen API key configuration: {exc}") from exc

    key = data.get("qwen_api_key", "")
    return key.strip() if isinstance(key, str) and key.strip() else None


def get_coding_model(gemini_model_name: str):
    qwen_api_key = get_qwen_api_key()
    if qwen_api_key:
        return QwenModel(qwen_api_key, QWEN_MODEL)

    with API_CONFIG_PATH.open("r", encoding="utf-8") as config_file:
        config = json.load(config_file)
    gemini_api_key = config.get("gemini_api_key", "").strip()
    if not gemini_api_key:
        raise ValueError(
            "No coding model is configured. Set QWEN_API_KEY or add "
            "gemini_api_key to config/api_keys.json."
        )
    return GeminiModel(gemini_api_key, gemini_model_name)
