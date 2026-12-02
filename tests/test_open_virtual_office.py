import io
import subprocess
import unittest
from unittest.mock import MagicMock, patch

from actions import open_virtual_office as office_action


class VirtualOfficeLauncherTests(unittest.TestCase):
    @staticmethod
    def response():
        response = io.BytesIO(b"<title>MARK Virtual Office</title>")
        response.status = 200
        return response

    @patch("actions.open_virtual_office.webbrowser.open", return_value=True)
    @patch("actions.open_virtual_office.urllib.request.urlopen")
    @patch("actions.open_virtual_office.subprocess.Popen")
    def test_opens_an_existing_office_without_starting_another_server(
        self, start_process, urlopen, open_browser
    ):
        urlopen.return_value = self.response()

        result = office_action.open_virtual_office()

        start_process.assert_not_called()
        open_browser.assert_called_once_with("http://127.0.0.1:8765", new=2)
        self.assertIn("invite code", result)

    @patch("actions.open_virtual_office.webbrowser.open", return_value=True)
    @patch("actions.open_virtual_office.urllib.request.urlopen")
    @patch("actions.open_virtual_office.subprocess.Popen")
    def test_starts_server_and_waits_until_it_is_ready(
        self, start_process, urlopen, open_browser
    ):
        process = MagicMock()
        process.poll.return_value = None
        start_process.return_value = process
        urlopen.side_effect = [OSError("not ready"), self.response()]

        result = office_action.open_virtual_office()

        start_process.assert_called_once()
        command = start_process.call_args.args[0]
        self.assertEqual(command[-2:], ["-m", "virtual_office"])
        self.assertEqual(start_process.call_args.kwargs["cwd"], str(office_action._project_root()))
        open_browser.assert_called_once_with("http://127.0.0.1:8765", new=2)
        self.assertIn("127.0.0.1:8765", result)

    @patch("actions.open_virtual_office.urllib.request.urlopen")
    @patch("actions.open_virtual_office.subprocess.Popen")
    def test_reports_a_server_that_exits_before_startup(self, start_process, urlopen):
        process = MagicMock()
        process.poll.return_value = 2
        start_process.return_value = process
        urlopen.side_effect = [
            OSError("not ready"),
            OSError("still not ready"),
            OSError("still not ready"),
        ]

        with self.assertRaisesRegex(RuntimeError, "stopped before it was ready"):
            office_action.open_virtual_office()

    @patch.dict("os.environ", {"MARK_OFFICE_PORT": "invalid"})
    def test_rejects_an_invalid_port(self):
        with self.assertRaisesRegex(RuntimeError, "valid port"):
            office_action.open_virtual_office()

    @patch("actions.open_virtual_office.webbrowser.open", return_value=False)
    @patch("actions.open_virtual_office.urllib.request.urlopen")
    def test_reports_when_the_browser_cannot_be_opened(self, urlopen, open_browser):
        urlopen.return_value = self.response()

        with self.assertRaisesRegex(RuntimeError, "no browser could be opened"):
            office_action.open_virtual_office()

        open_browser.assert_called_once()


if __name__ == "__main__":
    unittest.main()
