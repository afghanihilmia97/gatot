# 🤖 MARK XXXIX-OR (39)
### The Ultimate Cross-Platform Personal AI Assistant — By FatihMakes

> 📺 **[Watch the full setup video on YouTube](https://youtu.be/ldvDNzwnM8k)**

A real-time voice AI that can hear, see, understand, and control your computer — on any OS. Supporting Windows, macOS, and Linux. Local execution. Zero subscriptions. Engineered for total autonomy.

---

## ✨ Overview

MARK XXXIX-OR represents the pinnacle of the Jarvis series, evolving into a more flexible and robust system. It bridges the gap between the operating system and human intent. Through natural dialogue, Mark 39 analyzes your screen, processes uploaded documents, and executes complex workflows with a brand-new, adaptive interface.

It's not just an assistant — it's an extension of your digital life.

---

## 🚀 Capabilities

### Core Features
| Feature | Description |
|---|---|
| 🎙️ Real-time Voice | Ultra-low latency conversation in any language |
| 🖥️ System Control | Launch apps, manage files, execute terminal commands |
| 🧩 Autonomous Tasks | High-level planning for complex, multi-step goals |
| 👁️ Visual Awareness | Real-time screen processing and webcam vision |
| 🧠 Persistent Memory | Deeply remembers your projects, preferences, and personal context |
| ⌨️ Hybrid Input | Seamlessly switch between keyboard typing and voice commands |

---

## 🆕 What's New in XXXIX-OR

- 📂 **Advanced File Handling** — New support for direct file uploads. Drop PDFs, source code, or images into the assistant to have them analyzed, summarized, or edited instantly.
- 🎨 **Adaptive & Flexible UI** — A complete overhaul of the interface. The new UI is fully resizable and responsive, featuring transparency controls and customizable layouts to fit your workspace perfectly.
- 🐧🍎 **Refined Cross-Platform Stability** — Major fixes for macOS and Linux compatibility. Core system actions are now more consistent across all three major operating systems.
- ⚡ **Optimized Core Engine** — Significant performance boost in tool-calling logic and response generation, resulting in a 40% faster interaction speed.
- 🔀 **OpenRouter Integration** — Selected action modules (web search, memory, flight finder, desktop control, and more) now route their LLM calls through OpenRouter's free-tier models. This significantly increases the effective request limit without any additional cost, while Gemini Live continues to handle real-time voice and tool-calling.
- 🎬 **Capture Studio MVP** — Open **CAPTURE STUDIO** in the desktop app to create scenes, manage display/image sources, preview the screen, and record MP4 video with an optional microphone track. If FFmpeg is unavailable, microphone audio is saved as a separate WAV file.

Capture Studio currently records the primary display and supports static image overlays. It does not yet support live streaming, webcam/window capture, multiple display selection, or saving scene layouts between launches.

---

## ⚡ Quick Start

```bash
git clone https://github.com/FatihMakes/Mark-XXXIX-OR.git
cd Mark-XXXIX-OR
pip install -r requirements.txt
playwright install
python main.py
```

> ⚠️ **Installation Note:** To keep the repository lightweight, some OS-specific dependencies are not bundled in `requirements.txt`. If you run into a `ModuleNotFoundError`, simply install the missing package via `pip install <module_name>` for your specific system.

---

## 📋 Requirements

| Requirement | Details |
|---|---|
| **OS** | Windows 10/11, macOS, or Linux |
| **Python** | 3.11 or 3.12 |
| **Microphone** | Required for voice interaction |
| **API Keys** | Free Gemini API key + Free OpenRouter API key |

### Optional Qwen coding agent

The code helper and multi-file development agent use Qwen (`qwen3-coder-plus`) when a DashScope API key is configured. The Video Veo workspace can also use Qwen to turn the submitted description into a clear video prompt before Google Veo generates the video. Gemini remains the fallback for coding tasks and continues to handle live voice, vision, and the assistant's main conversation. Enter the optional Qwen key during first-time setup, or set `QWEN_API_KEY` in the environment; the environment variable takes precedence over `qwen_api_key` in `config/api_keys.json`. Without a Qwen key, coding uses Gemini and video generation uses the submitted prompt unchanged. Qwen receives coding requests and video descriptions only when those features are used.

---

## ⚠️ License

Personal and non-commercial use only.
Licensed under **[Creative Commons BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)**.

---

## 👤 Connect with the Creator

Engineered by a developer building a real-world JARVIS-style assistant.
⭐ **Star the repository to support the journey to Mark 100.**

| Platform | Link |
|---|---|
| YouTube | [@FatihMakes](https://www.youtube.com/@FatihMakes) |
| Instagram | [@fatihmakes](https://www.instagram.com/fatihmakes) |

---

## 🏢 MARK Virtual Office (MVP)

MARK also includes a lightweight team workspace that runs locally in your browser. It provides member accounts, invite-only workspace joining, shared chat rooms, a task board, a team agenda, and an AI agent that can work with the current team's workspace data.

### Start the office

From the project folder, run:

```bash
python -m virtual_office
```

Then open **http://127.0.0.1:8765**. The first account creates a workspace; share the invite code shown in the sidebar so teammates can join. A workspace database is created at `virtual_office/data/office.sqlite3`. Workspace updates are refreshed in the browser every 12 seconds.

The office AI uses `GEMINI_API_KEY` if set, or the existing `gemini_api_key` in `config/api_keys.json`. When someone submits an AI request, their prompt, conversation history, and workspace context (members, rooms, tasks, upcoming events, and recent messages) are sent to Google's Gemini API.

The **Kantor 3D** page adds an interactive 3D view of the signed-in workspace. It uses the same MARK login and shows workspace members and their assigned task status; it does not create or modify tasks. The page and its Three.js runtime are served locally, and agent data is limited to the signed-in member's workspace.

The MARK AI Agent can create and update tasks, schedule events, and create chat rooms. It can also draft a message to a team room; a member must explicitly confirm before that message is sent. It does not delete tasks, events, rooms, or messages.

The **Video Veo** workspace page uses the same `GEMINI_API_KEY` / `gemini_api_key` configuration to generate videos with Google Veo 3.1. Choose 8, 15, 30, 60, 90, or up to 148 seconds; longer clips are built from an 8-second clip plus 7-second extensions (up to 21 Veo operations, at 720p). Actual durations are approximately 8, 15, 36, 64, 92, and 148 seconds respectively. Each job displays its operation count and progress. You must explicitly confirm the possible Google API quota usage and charges before a job starts; no Veo API call is made merely by opening the page. The server processes at most one video at a time per workspace and two jobs overall. Completed MP4s are stored locally under `virtual_office/data/videos` (or beside the database if `MARK_OFFICE_DB` is set) and can be viewed/downloaded by workspace members. A server restart marks in-progress jobs as failed; it does not remove completed videos.

By default the server only listens on this computer. For a private trusted local network, set `MARK_OFFICE_HOST=0.0.0.0` before starting it and use the host computer's LAN address. This MVP uses HTTP and is intended for local/private-network trials, not direct public-internet exposure; use HTTPS and a production-grade deployment before using it over an untrusted network.

When MARK/Jarvis is running, say or type **"Buka Virtual Office"** or **"Buka kantor virtual tim"**. Jarvis starts the office server if needed and opens it in your default browser.

### Run Virtual Office tests

```bash
python -m unittest tests.test_virtual_office
python -m unittest tests.test_open_virtual_office
```

### Windows: Jalankan Gatot saat login dan panggil ke depan

Saat Gatot dibuka pertama kali di Windows, listener pemanggilan otomatis didaftarkan ke startup
pengguna melalui registry `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`. Listener itu
membuka Gatot setelah Windows login dan menjalankan shortcut secara mandiri dari jendela Qt.

Tekan **Ctrl+Alt+G** untuk memunculkan dan mengaktifkan jendela Gatot jika jendela sedang
dipinimkan atau tertutup oleh aplikasi lain. Membuka aplikasi kedua kali juga akan membawa
jendela yang sudah berjalan ke depan, tanpa membuat proses ganda.

Perintah startup dapat dikelola secara manual:

```powershell
python gatot_startup.py --register
python gatot_startup.py --unregister
python gatot_startup.py --wake
```
