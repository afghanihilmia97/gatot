import os
from dataclasses import dataclass

import requests


DASHSCOPE_API_URL = (
    "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions"
)
DEFAULT_MODEL = "qwen3-coder-plus"
REQUEST_TIMEOUT = 90


@dataclass
class QwenResponse:
    text: str


class QwenModel:
    def __init__(
        self,
        api_key: str,
        model_name: str = DEFAULT_MODEL,
        system_instruction: str | None = None,
    ):
        if not api_key.strip():
            raise ValueError("Qwen API key must not be empty.")
        self.api_key = api_key.strip()
        self.model_name = model_name
        self.system_instruction = system_instruction

    def generate_content(self, contents: str) -> QwenResponse:
        if not isinstance(contents, str) or not contents.strip():
            raise ValueError("Qwen prompt must be a non-empty string.")

        messages = []
        if self.system_instruction:
            messages.append({"role": "system", "content": self.system_instruction})
        messages.append({"role": "user", "content": contents})

        response = requests.post(
            DASHSCOPE_API_URL,
            headers={
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": self.model_name,
                "messages": messages,
            },
            timeout=REQUEST_TIMEOUT,
        )
        response.raise_for_status()

        try:
            data = response.json()
            text = data["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise RuntimeError("Qwen API returned an invalid completion response.") from exc

        if not isinstance(text, str) or not text.strip():
            raise RuntimeError("Qwen API returned an empty completion.")
        return QwenResponse(text=text)
