import http.cookiejar
import io
import json
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from virtual_office import server as office


class VirtualOfficeTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.original_db_path = office.DB_PATH
        office.DB_PATH = Path(self.temp_dir.name) / "office.sqlite3"
        office.initialize_database()
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), office.OfficeHandler)
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        self.base_url = f"http://127.0.0.1:{self.httpd.server_port}"
        self.cookies = http.cookiejar.CookieJar()
        self.client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.cookies))

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join(timeout=3)
        office.DB_PATH = self.original_db_path
        self.temp_dir.cleanup()

    def request(self, path, method="GET", payload=None, client=None):
        data = None if payload is None else json.dumps(payload).encode("utf-8")
        request = urllib.request.Request(
            self.base_url + path,
            data=data,
            method=method,
            headers={"Content-Type": "application/json"} if data is not None else {},
        )
        try:
            with (client or self.client).open(request, timeout=3) as response:
                raw = response.read()
                content_type = response.headers.get("Content-Type", "")
                body = json.loads(raw.decode("utf-8")) if "application/json" in content_type else raw
                return response.status, body, response.headers
        except urllib.error.HTTPError as error:
            try:
                return error.code, json.loads(error.read().decode("utf-8")), error.headers
            finally:
                error.close()

    def register(self, name, email, invite_code="", client=None):
        return self.request(
            "/api/register",
            "POST",
            {
                "name": name,
                "email": email,
                "password": "long-enough-password",
                "invite_code": invite_code,
            },
            client=client,
        )

    def fake_agent(self, reply, actions):
        payload = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {"text": json.dumps({"reply": reply, "actions": actions})}
                        ]
                    }
                }
            ]
        }
        return io.BytesIO(json.dumps(payload).encode("utf-8"))

    def wait_for_video_status(self, video_id, expected_status, timeout=4):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            with office.database() as db:
                row = db.execute(
                    "SELECT status FROM video_jobs WHERE id = ?",
                    (video_id,),
                ).fetchone()
            if row and row["status"] == expected_status:
                return
            time.sleep(0.02)
        self.fail(f"Video job {video_id} did not reach {expected_status}.")

    def test_registration_invitation_and_workspace_collaboration(self):
        status, _, headers = self.register("Ayu", "ayu@example.com")
        self.assertEqual(status, 201)
        self.assertIn("HttpOnly", headers["Set-Cookie"])

        _, owner_state, _ = self.request("/api/state")
        invite_code = owner_state["workspace"]["invite_code"]
        self.assertEqual(owner_state["workspace"]["name"], "Kantor Ayu")

        guest_cookies = http.cookiejar.CookieJar()
        guest_client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(guest_cookies))
        status, _, _ = self.register("Bima", "bima@example.com", invite_code, client=guest_client)
        self.assertEqual(status, 201)
        _, guest_state, _ = self.request("/api/state", client=guest_client)
        self.assertEqual(len(guest_state["members"]), 2)
        self.assertEqual(guest_state["workspace"]["invite_code"], invite_code)

        room_status, room, _ = self.request(
            "/api/rooms", "POST", {"name": "Produk"}, client=guest_client
        )
        self.assertEqual(room_status, 201)
        message_status, _, _ = self.request(
            "/api/messages",
            "POST",
            {"room_id": room["id"], "content": "Halo tim!"},
            client=guest_client,
        )
        self.assertEqual(message_status, 201)

        task_status, task, _ = self.request(
            "/api/tasks",
            "POST",
            {"title": "Siapkan demo", "assignee": "Ayu", "due_date": "2026-10-20"},
        )
        self.assertEqual(task_status, 201)
        update_status, _, _ = self.request(
            f"/api/tasks/{task['id']}", "PATCH", {"status": "doing"}
        )
        self.assertEqual(update_status, 200)

        event_status, _, _ = self.request(
            "/api/events",
            "POST",
            {"title": "Weekly sync", "starts_at": "2026-10-20T09:30:00+07:00"},
        )
        self.assertEqual(event_status, 201)

        _, refreshed, _ = self.request("/api/state")
        self.assertEqual(refreshed["tasks"][0]["status"], "doing")
        self.assertEqual(refreshed["messages"][0]["content"], "Halo tim!")
        self.assertEqual(refreshed["events"][0]["title"], "Weekly sync")

    def test_workspace_data_is_private_and_login_restores_session(self):
        self.register("Ayu", "ayu@example.com")
        _, owner_state, _ = self.request("/api/state")
        self.register("Bima", "bima@example.com", owner_state["workspace"]["invite_code"])

        guest_cookies = http.cookiejar.CookieJar()
        guest_client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(guest_cookies))
        status, _, _ = self.request(
            "/api/tasks/1", "PATCH", {"status": "done"}, client=guest_client
        )
        self.assertEqual(status, 401)

        self.request("/api/logout", "POST", {}, client=self.client)
        status, _, _ = self.request(
            "/api/login",
            "POST",
            {"email": "ayu@example.com", "password": "long-enough-password"},
        )
        self.assertEqual(status, 200)
        status, state, _ = self.request("/api/state")
        self.assertEqual(status, 200)
        self.assertEqual(state["user"]["email"], "ayu@example.com")

    def test_3d_office_is_authenticated_and_uses_workspace_members_and_tasks(self):
        anonymous = urllib.request.build_opener()
        status, _, _ = self.request("/api/agents", client=anonymous)
        self.assertEqual(status, 401)
        status, _, _ = self.request("/api/config", client=anonymous)
        self.assertEqual(status, 401)

        status, _, _ = self.register("Ayu <script>", "ayu@example.com")
        self.assertEqual(status, 201)
        _, owner_state, _ = self.request("/api/state")
        _, _, _ = self.register(
            "Bima",
            "bima@example.com",
            owner_state["workspace"]["invite_code"],
        )

        status, task, _ = self.request(
            "/api/tasks",
            "POST",
            {"title": "Review launch", "assignee": "Bima"},
        )
        self.assertEqual(status, 201)
        status, _, _ = self.request(
            f"/api/tasks/{task['id']}",
            "PATCH",
            {"status": "doing"},
        )
        self.assertEqual(status, 200)

        status, task, _ = self.request(
            "/api/tasks",
            "POST",
            {"title": "Archive old report", "assignee": "Ayu <script>"},
        )
        self.assertEqual(status, 201)
        status, _, _ = self.request(
            f"/api/tasks/{task['id']}",
            "PATCH",
            {"status": "done"},
        )
        self.assertEqual(status, 200)

        status, agents, headers = self.request("/api/agents")
        self.assertEqual(status, 200)
        self.assertEqual([agent["name"] for agent in agents], ["Ayu <script>", "Bima"])
        self.assertEqual(agents[0]["status"], "idle")
        self.assertEqual(agents[0]["stats"]["tasksDone"], 1)
        self.assertEqual(agents[1]["status"], "working")
        self.assertEqual(agents[1]["task"], "Review launch")
        self.assertEqual(agents[1]["stats"]["active"], 1)
        self.assertEqual(headers["Cache-Control"], "no-store")

        status, page, headers = self.request("/agents-office")
        self.assertEqual(status, 200)
        self.assertIn("MARK — Kantor 3D".encode("utf-8"), page)
        self.assertIn(b"Review launch", page)
        self.assertIn(b"\\u003cscript\\u003e", page)
        self.assertNotIn(b"__MARK_OFFICE_AGENTS__", page)
        self.assertNotIn(b"cdnjs.cloudflare.com", page)
        self.assertRegex(
            headers["Content-Security-Policy"],
            r"script-src 'self' 'nonce-[^']+'",
        )
        self.assertEqual(headers["Cache-Control"], "private, no-store")

        status, config, _ = self.request("/api/config")
        self.assertEqual(status, 200)
        self.assertEqual(config["mode"], "mark_workspace")
        self.assertFalse(config["enable_sse"])

        status, runtime, headers = self.request("/static/three.min.js")
        self.assertEqual(status, 200)
        self.assertIn("javascript", headers["Content-Type"])
        self.assertIn(b"THREE", runtime)

    def test_3d_office_data_is_limited_to_the_authenticated_workspace(self):
        self.register("Ayu", "ayu@example.com")
        self.request(
            "/api/tasks",
            "POST",
            {"title": "Private workspace task", "assignee": "Ayu"},
        )
        salt = office.secrets.token_bytes(16)
        password = "another-long-password"
        with office.database() as db:
            cursor = db.execute(
                "INSERT INTO workspaces(name, invite_code) VALUES (?, ?)",
                ("Other Workspace", "ANOTHER1"),
            )
            workspace_id = cursor.lastrowid
            db.execute(
                """
                INSERT INTO users(workspace_id, name, email, password_salt, password_hash)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    workspace_id,
                    "Bima",
                    "bima@example.com",
                    salt.hex(),
                    office._password_hash(password, salt).hex(),
                ),
            )

        other_client = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )
        status, _, _ = self.request(
            "/api/login",
            "POST",
            {"email": "bima@example.com", "password": password},
            client=other_client,
        )
        self.assertEqual(status, 200)

        status, owner_agents, _ = self.request("/api/agents")
        self.assertEqual(status, 200)
        self.assertEqual([agent["name"] for agent in owner_agents], ["Ayu"])
        status, other_agents, _ = self.request("/api/agents", client=other_client)
        self.assertEqual(status, 200)
        self.assertEqual([agent["name"] for agent in other_agents], ["Bima"])
        self.assertNotIn("Private workspace task", str(other_agents))

    def test_invitation_and_authentication_errors_are_explicit(self):
        status, result, _ = self.request("/api/state")
        self.assertEqual(status, 401)
        self.assertIn("error", result)

        status, result, _ = self.register("Ayu", "ayu@example.com", "INVALID")
        self.assertEqual(status, 400)
        self.assertIn("undangan", result["error"])

        self.register("Ayu", "ayu@example.com")
        status, result, _ = self.request(
            "/api/login",
            "POST",
            {"email": "ayu@example.com", "password": "wrong-password"},
        )
        self.assertEqual(status, 401)
        self.assertIn("salah", result["error"])

    def test_page_assets_and_date_validation(self):
        status, page, headers = self.request("/")
        self.assertEqual(status, 200)
        self.assertIn("text/html", headers["Content-Type"])
        self.assertIn(b"MARK Virtual Office", page)

        status, style, headers = self.request("/static/app.css")
        self.assertEqual(status, 200)
        self.assertIn("text/css", headers["Content-Type"])
        self.assertIn(b".app-shell", style)

        self.register("Ayu", "ayu@example.com")
        status, result, _ = self.request(
            "/api/tasks",
            "POST",
            {"title": "Invalid date", "due_date": "2026-99-99"},
        )
        self.assertEqual(status, 400)
        self.assertIn("Tanggal tenggat", result["error"])

        status, result, _ = self.request(
            "/api/events",
            "POST",
            {"title": "Invalid event", "starts_at": "not-a-date"},
        )
        self.assertEqual(status, 400)
        self.assertIn("Tanggal dan waktu", result["error"])

    def test_ai_agent_executes_workspace_actions_and_uses_conversation_history(self):
        self.register("Ayu", "ayu@example.com")
        self.register("Bima", "bima@example.com", self.request("/api/state")[1]["workspace"]["invite_code"])
        status, first_task, _ = self.request(
            "/api/tasks", "POST", {"title": "Draft proposal", "assignee": "Ayu"}
        )
        self.assertEqual(status, 201)

        plan = {
            "reply": "Saya membuat tugas dan menjadwalkan rapat.",
            "actions": [
                {
                    "type": "create_task",
                    "title": "Kirim proposal",
                    "assignee": "Bima",
                    "due_date": "2026-10-20",
                },
                {"type": "update_task_status", "task_id": first_task["id"], "status": "doing"},
                {
                    "type": "create_event",
                    "title": "Review proposal",
                    "starts_at": "2026-10-20T09:30:00+07:00",
                },
                {"type": "create_room", "title": "Proyek"},
            ],
        }
        with (
            patch.object(office.OfficeHandler, "_get_gemini_key", return_value="test-api-key"),
            patch(
                "virtual_office.server.urllib.request.urlopen",
                return_value=self.fake_agent(plan["reply"], plan["actions"]),
            ) as gemini_call,
        ):
            status, result, _ = self.request(
                "/api/ai",
                "POST",
                {
                    "message": "Lakukan semua yang kita sepakati.",
                    "history": [
                        {"role": "user", "content": "Buat rencana proposal."},
                        {"role": "model", "content": "Kita akan membuat rencana."},
                    ],
                },
            )
        self.assertEqual(status, 200)
        self.assertEqual(result["answer"], plan["reply"])
        self.assertEqual([action["type"] for action in result["actions"]], [
            "create_task", "update_task_status", "create_event", "create_room",
        ])
        self.assertFalse([action for action in result["actions"] if action.get("error")])

        api_request = gemini_call.call_args.args[0]
        request_payload = json.loads(api_request.data.decode("utf-8"))
        self.assertEqual(api_request.get_header("X-goog-api-key"), "test-api-key")
        self.assertEqual(
            [entry["role"] for entry in request_payload["contents"]],
            ["user", "model", "user"],
        )
        self.assertEqual(request_payload["generationConfig"]["responseMimeType"], "application/json")
        self.assertIn("recent_messages", request_payload["system_instruction"]["parts"][0]["text"])

        _, state, _ = self.request("/api/state")
        task_by_title = {task["title"]: task for task in state["tasks"]}
        self.assertEqual(task_by_title["Draft proposal"]["status"], "doing")
        self.assertEqual(task_by_title["Kirim proposal"]["assignee"], "Bima")
        self.assertEqual(state["events"][0]["title"], "Review proposal")
        self.assertIn("Proyek", [room["name"] for room in state["rooms"]])

    def test_agent_message_requires_owner_confirmation_and_can_only_be_sent_once(self):
        self.register("Ayu", "ayu@example.com")
        invite = self.request("/api/state")[1]["workspace"]["invite_code"]
        room = self.request("/api/state")[1]["rooms"][0]
        guest_cookies = http.cookiejar.CookieJar()
        guest_client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(guest_cookies))
        self.register("Bima", "bima@example.com", invite, client=guest_client)

        action = {
            "type": "send_message",
            "room_id": room["id"],
            "content": "Halo tim, target pekan ini sudah siap.",
        }
        with (
            patch.object(office.OfficeHandler, "_get_gemini_key", return_value="test-api-key"),
            patch(
                "virtual_office.server.urllib.request.urlopen",
                return_value=self.fake_agent("Saya siapkan drafnya.", [action]),
            ),
        ):
            status, result, _ = self.request(
                "/api/ai", "POST", {"message": "Siapkan pesan untuk tim."}
            )
        self.assertEqual(status, 200)
        draft = result["actions"][0]
        self.assertEqual(draft["type"], "send_message")

        _, state_before, _ = self.request("/api/state")
        self.assertEqual(state_before["messages"], [])
        status, _, _ = self.request(
            "/api/ai/confirm",
            "POST",
            {"draft_id": draft["confirmation_id"]},
            client=guest_client,
        )
        self.assertEqual(status, 404)

        status, confirmed, _ = self.request(
            "/api/ai/confirm",
            "POST",
            {"draft_id": draft["confirmation_id"]},
        )
        self.assertEqual(status, 200)
        self.assertEqual(confirmed["room_id"], room["id"])
        _, state_after, _ = self.request("/api/state")
        self.assertEqual(state_after["messages"][0]["content"], action["content"])

        status, duplicate, _ = self.request(
            "/api/ai/confirm",
            "POST",
            {"draft_id": draft["confirmation_id"]},
        )
        self.assertEqual(status, 404)
        self.assertIn("kedaluwarsa", duplicate["error"])

    def test_agent_rejects_destructive_and_nonexistent_task_actions(self):
        self.register("Ayu", "ayu@example.com")
        status, task, _ = self.request("/api/tasks", "POST", {"title": "Do not delete"})
        self.assertEqual(status, 201)
        for action in (
            {"type": "delete_task", "task_id": task["id"]},
            {"type": "update_task_status", "task_id": 999_999, "status": "done"},
        ):
            with (
                patch.object(office.OfficeHandler, "_get_gemini_key", return_value="test-api-key"),
                patch(
                    "virtual_office.server.urllib.request.urlopen",
                    return_value=self.fake_agent("Saya tidak dapat melakukan itu.", [action]),
                ),
            ):
                status, result, _ = self.request(
                    "/api/ai", "POST", {"message": "Ubah data workspace."}
                )
            self.assertEqual(status, 200)
            self.assertEqual(len(result["actions"]), 1)
            self.assertIn("error", result["actions"][0])
        _, state, _ = self.request("/api/state")
        self.assertEqual(len(state["tasks"]), 1)
        self.assertEqual(state["tasks"][0]["status"], "todo")

    def test_veo_duration_calculation_and_generation_extensions(self):
        expected_durations = {8: 8, 15: 15, 30: 36, 60: 64, 90: 92, 148: 148}
        for requested_duration, result_duration in expected_durations.items():
            self.assertEqual(
                office.video_generation.actual_duration(requested_duration),
                result_duration,
            )
        self.assertEqual(office.video_generation.operation_count(148), 21)
        with self.assertRaises(ValueError):
            office.video_generation.operation_count(9)

        class FakeModels:
            def __init__(self):
                self.inputs = []

            def generate_videos(self, **kwargs):
                self.inputs.append(kwargs.get("video"))
                return SimpleNamespace(
                    done=True,
                    error=None,
                    response=SimpleNamespace(
                        generated_videos=[
                            SimpleNamespace(video=f"clip-{len(self.inputs)}")
                        ]
                    ),
                )

        class FakeClient:
            def __init__(self):
                self.models = FakeModels()
                self.operations = SimpleNamespace(get=lambda operation: operation)
                self.files = SimpleNamespace(
                    download=lambda file, destination: Path(destination).write_bytes(
                        b"fake-mp4"
                    )
                )

        fake_client = FakeClient()
        progress = []
        output = Path(self.temp_dir.name) / "videos" / "test.mp4"
        with patch.object(
            office.video_generation.genai, "Client", return_value=fake_client
        ):
            generated_path, duration = office.video_generation.generate_video(
                api_key="test-key",
                prompt="A quiet forest at sunrise",
                requested_duration=15,
                aspect_ratio="16:9",
                output_path=output,
                progress=lambda label, percent: progress.append(percent),
            )
        self.assertEqual(generated_path, output)
        self.assertEqual(duration, 15)
        self.assertEqual(fake_client.models.inputs, [None, "clip-1"])
        self.assertEqual(output.read_bytes(), b"fake-mp4")
        self.assertEqual(progress, sorted(progress))
        self.assertEqual(progress[-1], 100)

    def test_video_api_requires_login_and_explicit_cost_confirmation(self):
        status, result, _ = self.request(
            "/api/videos",
            "POST",
            {
                "prompt": "A sunrise over a quiet forest",
                "duration": 8,
                "aspect_ratio": "16:9",
                "confirm_cost": True,
            },
            client=urllib.request.build_opener(),
        )
        self.assertEqual(status, 401)
        self.assertIn("masuk", result["error"])

        self.register("Ayu", "ayu@example.com")
        with patch.object(office.OfficeHandler, "_get_gemini_key") as get_key:
            status, result, _ = self.request(
                "/api/videos",
                "POST",
                {
                    "prompt": "A sunrise over a quiet forest",
                    "duration": 8,
                    "aspect_ratio": "16:9",
                    "confirm_cost": False,
                },
            )
        self.assertEqual(status, 400)
        self.assertIn("Konfirmasi", result["error"])
        get_key.assert_not_called()

        status, result, _ = self.request(
            "/api/videos",
            "POST",
            {
                "prompt": "A sunrise over a quiet forest",
                "duration": 9,
                "aspect_ratio": "16:9",
                "confirm_cost": True,
            },
        )
        self.assertEqual(status, 400)
        self.assertIn("durasi", result["error"])

    def test_video_job_progress_download_and_workspace_isolation(self):
        self.register("Ayu", "ayu@example.com")
        generation_started = threading.Event()
        finish_generation = threading.Event()

        def fake_generate_video(**kwargs):
            generation_started.set()
            self.assertTrue(finish_generation.wait(timeout=3))
            kwargs["output_path"].parent.mkdir(parents=True, exist_ok=True)
            kwargs["output_path"].write_bytes(b"workspace-video")
            kwargs["progress"]("Video is ready", 100)
            return kwargs["output_path"], 8

        generate_video = MagicMock(side_effect=fake_generate_video)
        with (
            patch.object(office.OfficeHandler, "_get_gemini_key", return_value="test-key"),
            patch("virtual_office.server.prepare_video_prompt", side_effect=lambda prompt: f"Prepared: {prompt}"),
            patch.object(office.video_generation, "generate_video", generate_video),
        ):
            status, job, _ = self.request(
                "/api/videos",
                "POST",
                {
                    "prompt": "A sunrise over a quiet forest",
                    "duration": 8,
                    "aspect_ratio": "16:9",
                    "confirm_cost": True,
                },
            )
            self.assertEqual(status, 202)
            self.assertTrue(generation_started.wait(timeout=2))
            status, result, _ = self.request(
                "/api/videos",
                "POST",
                {
                    "prompt": "Another video",
                    "duration": 8,
                    "aspect_ratio": "16:9",
                    "confirm_cost": True,
                },
            )
            self.assertEqual(status, 409)
            self.assertIn("sudah memiliki job", result["error"])
            finish_generation.set()
            self.wait_for_video_status(job["id"], "completed")

        _, state, _ = self.request("/api/state")
        self.assertEqual(state["videos"][0]["status"], "completed")
        self.assertEqual(state["videos"][0]["operation_count"], 1)
        self.assertEqual(
            generate_video.call_args.kwargs["prompt"],
            "Prepared: A sunrise over a quiet forest",
        )
        status, listing, _ = self.request("/api/videos")
        self.assertEqual(status, 200)
        self.assertEqual(listing["videos"][0]["id"], job["id"])
        status, video_bytes, headers = self.request(
            f"/api/videos/{job['id']}/file"
        )
        self.assertEqual(status, 200)
        self.assertEqual(video_bytes, b"workspace-video")
        self.assertEqual(headers["Content-Type"], "video/mp4")
        self.assertIn("inline", headers["Content-Disposition"])
        self.assertIn(".mp4", headers["Content-Disposition"])

        other_cookies = http.cookiejar.CookieJar()
        other_client = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(other_cookies)
        )
        salt = b"0123456789abcdef"
        with office.database() as db:
            workspace_cursor = db.execute(
                "INSERT INTO workspaces(name, invite_code) VALUES (?, ?)",
                ("Kantor Bima", "BIMA0001"),
            )
            db.execute(
                """
                INSERT INTO users(workspace_id, name, email, password_salt, password_hash)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    workspace_cursor.lastrowid,
                    "Bima",
                    "bima@example.com",
                    salt.hex(),
                    office._password_hash("long-enough-password", salt).hex(),
                ),
            )
        status, _, _ = self.request(
            "/api/login",
            "POST",
            {"email": "bima@example.com", "password": "long-enough-password"},
            client=other_client,
        )
        self.assertEqual(status, 200)
        status, _, _ = self.request(
            f"/api/videos/{job['id']}/file", client=other_client
        )
        self.assertEqual(status, 404)

    def test_video_generation_failure_is_saved_and_visible(self):
        self.register("Ayu", "ayu@example.com")

        def fail_generation(**_kwargs):
            raise office.video_generation.VideoGenerationError(
                "Kuota Google Veo habis. Coba lagi nanti."
            )

        with (
            patch.object(office.OfficeHandler, "_get_gemini_key", return_value="test-key"),
            patch.object(
                office.video_generation, "generate_video", side_effect=fail_generation
            ),
        ):
            status, job, _ = self.request(
                "/api/videos",
                "POST",
                {
                    "prompt": "A sunrise over a quiet forest",
                    "duration": 8,
                    "aspect_ratio": "16:9",
                    "confirm_cost": True,
                },
            )
            self.assertEqual(status, 202)
            self.wait_for_video_status(job["id"], "failed")

        _, state, _ = self.request("/api/state")
        self.assertEqual(state["videos"][0]["status"], "failed")
        self.assertIn("Kuota Google Veo habis", state["videos"][0]["error"])
        status, _, _ = self.request(f"/api/videos/{job['id']}/file")
        self.assertEqual(status, 404)


if __name__ == "__main__":
    unittest.main()
