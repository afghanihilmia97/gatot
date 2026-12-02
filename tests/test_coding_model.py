import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from core import coding_model
from core.qwen_model import QwenModel


class CodingModelTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.config_path = Path(self.temp_dir.name) / "api_keys.json"
        self.config_path.write_text(
            json.dumps({"gemini_api_key": "gemini-test-key"}),
            encoding="utf-8",
        )
        self.config_patch = patch.object(
            coding_model, "API_CONFIG_PATH", self.config_path
        )
        self.config_patch.start()
        self.env_patch = patch.dict("os.environ", {}, clear=True)
        self.env_patch.start()

    def tearDown(self):
        self.env_patch.stop()
        self.config_patch.stop()
        self.temp_dir.cleanup()

    def test_uses_qwen_key_from_configuration(self):
        self.config_path.write_text(
            json.dumps({
                "gemini_api_key": "gemini-test-key",
                "qwen_api_key": "qwen-config-key",
            }),
            encoding="utf-8",
        )

        model = coding_model.get_coding_model("gemini-model")

        self.assertIsInstance(model, QwenModel)
        self.assertEqual(model.api_key, "qwen-config-key")

    def test_environment_qwen_key_takes_precedence(self):
        self.config_path.write_text(
            json.dumps({"qwen_api_key": "qwen-config-key"}),
            encoding="utf-8",
        )
        with patch.dict("os.environ", {"QWEN_API_KEY": "qwen-env-key"}):
            model = coding_model.get_coding_model("gemini-model")

        self.assertIsInstance(model, QwenModel)
        self.assertEqual(model.api_key, "qwen-env-key")

    def test_falls_back_to_gemini_when_qwen_is_not_configured(self):
        with patch("core.coding_model.GeminiModel") as gemini_model:
            model = coding_model.get_coding_model("gemini-model")

        gemini_model.assert_called_once_with("gemini-test-key", "gemini-model")
        self.assertIs(model, gemini_model.return_value)


if __name__ == "__main__":
    unittest.main()
