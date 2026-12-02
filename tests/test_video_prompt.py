import unittest
from unittest.mock import Mock, patch

from core import video_prompt


class VideoPromptTests(unittest.TestCase):
    @patch("core.video_prompt.get_qwen_api_key", return_value=None)
    def test_uses_original_prompt_when_qwen_is_not_configured(self, _get_key):
        self.assertEqual(
            video_prompt.prepare_video_prompt("  Forest at sunrise  "),
            "Forest at sunrise",
        )

    @patch("core.video_prompt.QwenModel")
    @patch("core.video_prompt.get_qwen_api_key", return_value="qwen-test-key")
    def test_uses_qwen_to_prepare_video_prompt(self, _get_key, qwen_model):
        response = Mock(text="A cinematic forest at sunrise.")
        qwen_model.return_value.generate_content.return_value = response

        result = video_prompt.prepare_video_prompt("Hutan saat matahari terbit")

        self.assertEqual(result, "A cinematic forest at sunrise.")
        qwen_model.assert_called_once()
        qwen_model.return_value.generate_content.assert_called_once()
        self.assertIn(
            "Hutan saat matahari terbit",
            qwen_model.return_value.generate_content.call_args.args[0],
        )

    @patch("core.video_prompt.QwenModel")
    @patch("core.video_prompt.get_qwen_api_key", return_value="qwen-test-key")
    def test_reports_qwen_failures_instead_of_silently_ignoring_them(
        self, _get_key, qwen_model
    ):
        qwen_model.return_value.generate_content.side_effect = TimeoutError()

        with self.assertRaisesRegex(video_prompt.VideoPromptError, "Qwen gagal"):
            video_prompt.prepare_video_prompt("A forest at sunrise")

    def test_rejects_empty_description(self):
        with self.assertRaisesRegex(ValueError, "must not be empty"):
            video_prompt.prepare_video_prompt(" ")


if __name__ == "__main__":
    unittest.main()
