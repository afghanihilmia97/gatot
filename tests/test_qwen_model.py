import unittest
from unittest.mock import Mock, patch

from core.qwen_model import DASHSCOPE_API_URL, QwenModel


class QwenModelTests(unittest.TestCase):
    @patch("core.qwen_model.requests.post")
    def test_generate_content_sends_compatible_chat_completion(self, post):
        response = Mock()
        response.json.return_value = {
            "choices": [{"message": {"content": "  generated code  "}}]
        }
        post.return_value = response

        result = QwenModel(
            "test-key",
            model_name="qwen3-coder-plus",
            system_instruction="You are a coding agent.",
        ).generate_content("Write a hello-world program.")

        self.assertEqual(result.text, "  generated code  ")
        post.assert_called_once_with(
            DASHSCOPE_API_URL,
            headers={
                "Authorization": "Bearer test-key",
                "Content-Type": "application/json",
            },
            json={
                "model": "qwen3-coder-plus",
                "messages": [
                    {"role": "system", "content": "You are a coding agent."},
                    {"role": "user", "content": "Write a hello-world program."},
                ],
            },
            timeout=90,
        )
        response.raise_for_status.assert_called_once_with()

    def test_rejects_empty_api_key(self):
        with self.assertRaisesRegex(ValueError, "API key"):
            QwenModel(" ")

    @patch("core.qwen_model.requests.post")
    def test_reports_invalid_response_shape(self, post):
        response = Mock()
        response.json.return_value = {"choices": []}
        post.return_value = response

        with self.assertRaisesRegex(RuntimeError, "invalid completion response"):
            QwenModel("test-key").generate_content("Prompt")


if __name__ == "__main__":
    unittest.main()
