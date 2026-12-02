from core.coding_model import get_qwen_api_key
from core.qwen_model import DEFAULT_MODEL, QwenModel


class VideoPromptError(RuntimeError):
    pass


def prepare_video_prompt(user_prompt: str) -> str:
    prompt = user_prompt.strip()
    if not prompt:
        raise ValueError("Video prompt must not be empty.")

    api_key = get_qwen_api_key()
    if not api_key:
        return prompt

    try:
        response = QwenModel(api_key, DEFAULT_MODEL).generate_content(
            "You write concise, vivid prompts for a text-to-video model. "
            "Turn the user's description into one clear English video prompt. "
            "Preserve the user's requested subject, events, setting, mood, and constraints. "
            "Do not add captions, logos, or unrelated details. Return only the final prompt.\n\n"
            f"User's video description:\n{prompt}"
        )
    except Exception as exc:
        raise VideoPromptError(
            f"Qwen gagal menyusun prompt video ({type(exc).__name__}). "
            "Periksa API key dan akses Qwen."
        ) from exc

    final_prompt = response.text.strip()
    if not final_prompt:
        raise VideoPromptError("Qwen tidak mengembalikan prompt video.")
    return final_prompt
