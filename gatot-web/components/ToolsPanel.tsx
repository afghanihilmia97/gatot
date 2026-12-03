"use client";

import { useEffect, useState } from "react";

interface MacroRow {
  id: string;
  name: string;
  kind: string;
  payload: Record<string, unknown>;
}

const HOTKEYS = [
  { label: "Alt+Tab", key: "alt+tab" },
  { label: "Win+D", key: "win+d" },
  { label: "Enter", key: "enter" },
  { label: "Esc", key: "esc" },
  { label: "Ctrl+S", key: "ctrl+s" },
  { label: "Backspace", key: "backspace" },
];

export function ToolsPanel({
  deviceId,
  pcOnline,
  onRunChatCommand,
  onUnauthorized,
}: {
  deviceId: string;
  pcOnline: boolean;
  onRunChatCommand: (text: string) => void;
  onUnauthorized: () => void;
}) {
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [typeText, setTypeText] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [focusMins, setFocusMins] = useState(25);
  const [blockedApps, setBlockedApps] = useState("");

  const [noteTitle, setNoteTitle] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [noteResult, setNoteResult] = useState("");

  const [shellCmd, setShellCmd] = useState("");
  const [shellOut, setShellOut] = useState("");

  const [macros, setMacros] = useState<MacroRow[]>([]);
  const [macroName, setMacroName] = useState("");
  const [macroCmd, setMacroCmd] = useState("");

  async function loadMacros() {
    const res = await fetch("/api/macros", { cache: "no-store" });
    if (res.ok) {
      const d = await res.json();
      setMacros(Array.isArray(d.macros) ? d.macros : []);
    }
  }

  useEffect(() => {
    loadMacros().catch(() => {});
  }, []);

  async function runDeviceAction(
    kind: string,
    payload: Record<string, unknown>,
    tag: string
  ) {
    setBusy(tag);
    setNotice("");
    setError("");
    try {
      const res = await fetch("/api/device-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: deviceId || undefined,
          kind,
          payload,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return null;
      }
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Aksi gagal.");
        return null;
      }
      if (data.message) setNotice(data.message);
      return data;
    } catch {
      setError("Koneksi ke server terputus.");
      return null;
    } finally {
      setBusy("");
    }
  }

  async function saveVoiceNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteBody.trim()) return;
    setBusy("note");
    setError("");
    setNoteResult("");
    try {
      const res = await fetch("/api/voice-note", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: deviceId || undefined,
          title: noteTitle.trim() || "Catatan-Gatot",
          text: noteBody.trim(),
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Gagal menyimpan catatan.");
        return;
      }
      setNoteResult(`Tersimpan di laptop: ${data.savedTo}`);
      setNoteTitle("");
      setNoteBody("");
    } catch {
      setError("Gagal menghubungi endpoint Voice Note.");
    } finally {
      setBusy("");
    }
  }

  async function addMacro(e: React.FormEvent) {
    e.preventDefault();
    if (!macroName.trim() || !macroCmd.trim()) return;
    const res = await fetch("/api/macros", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: macroName.trim(),
        kind: "command",
        payload: { text: macroCmd.trim() },
      }),
    });
    if (res.ok) {
      setMacroName("");
      setMacroCmd("");
      loadMacros();
    }
  }

  async function removeMacro(id: string) {
    const res = await fetch(`/api/macros?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) loadMacros();
  }

  return (
    <>
      {notice && (
        <div className="info-banner" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Remote Keyboard &amp; Shortcut</h2>
        </div>
        <div className="screen-actions">
          {HOTKEYS.map((hk) => (
            <button
              key={hk.key}
              type="button"
              className="btn-secondary"
              disabled={!pcOnline || Boolean(busy)}
              onClick={() => runDeviceAction("remote_keys", { hotkey: hk.key }, hk.key)}
            >
              {hk.label}
            </button>
          ))}
        </div>
        <form
          className="inline-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!typeText.trim()) return;
            runDeviceAction("remote_keys", { text: typeText }, "type");
            setTypeText("");
          }}
        >
          <input
            type="text"
            className="composer-input"
            placeholder="Ketik teks untuk langsung ditulis di laptop..."
            value={typeText}
            onChange={(e) => setTypeText(e.target.value)}
            disabled={!pcOnline || Boolean(busy)}
          />
          <button
            type="submit"
            className="btn-primary"
            disabled={!pcOnline || Boolean(busy) || !typeText.trim()}
          >
            Ketik
          </button>
        </form>
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Media, Volume &amp; Presentasi</h2>
        </div>
        <div className="screen-actions">
          {[
            { label: "Prev", act: "prev" },
            { label: "Play/Pause", act: "play_pause" },
            { label: "Next", act: "next" },
            { label: "Vol -", act: "vol_down" },
            { label: "Vol +", act: "vol_up" },
            { label: "Slide Prev", act: "slide_prev" },
            { label: "Slide Next", act: "slide_next" },
          ].map((btn) => (
            <button
              key={btn.act}
              type="button"
              className="btn-secondary"
              disabled={!pcOnline || Boolean(busy)}
              onClick={() => runDeviceAction("media_control", { action: btn.act }, btn.act)}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Buka Link &amp; Mode Fokus</h2>
        </div>
        <form
          className="inline-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!urlInput.trim()) return;
            runDeviceAction("open_url", { url: urlInput.trim() }, "url");
            setUrlInput("");
          }}
        >
          <input
            type="text"
            className="composer-input"
            placeholder="Tempel link (YouTube, Docs, web) untuk dibuka di laptop..."
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            disabled={!pcOnline || Boolean(busy)}
          />
          <button
            type="submit"
            className="btn-primary"
            disabled={!pcOnline || Boolean(busy) || !urlInput.trim()}
          >
            Buka Link
          </button>
        </form>

        <div className="inline-row">
          <select
            className="device-select"
            value={focusMins}
            onChange={(e) => setFocusMins(Number(e.target.value))}
            disabled={!pcOnline}
          >
            <option value={25}>Fokus 25 mnt</option>
            <option value={50}>Fokus 50 mnt</option>
            <option value={90}>Fokus 90 mnt</option>
          </select>
          <input
            type="text"
            className="composer-input"
            placeholder="App diblokir opsional (mis. steam, discord)"
            value={blockedApps}
            onChange={(e) => setBlockedApps(e.target.value)}
            disabled={!pcOnline || Boolean(busy)}
          />
          <button
            type="button"
            className="btn-secondary"
            disabled={!pcOnline || Boolean(busy)}
            onClick={() =>
              runDeviceAction(
                "focus_mode",
                {
                  minutes: focusMins,
                  blocked_apps: blockedApps
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                },
                "focus"
              )
            }
          >
            Mulai Fokus
          </button>
        </div>
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Voice Note ke Dokumen Laptop</h2>
        </div>
        <form className="list-stack" onSubmit={saveVoiceNote}>
          <input
            type="text"
            className="text-input"
            placeholder="Judul catatan (mis. Rapat Proyek)"
            value={noteTitle}
            onChange={(e) => setNoteTitle(e.target.value)}
            disabled={!pcOnline || busy === "note"}
          />
          <input
            type="text"
            className="text-input"
            placeholder="Tulis atau dikte poin mentah, AI akan rapikan ke Documents/GatotNotes..."
            value={noteBody}
            onChange={(e) => setNoteBody(e.target.value)}
            disabled={!pcOnline || busy === "note"}
          />
          <button
            type="submit"
            className="btn-primary"
            disabled={!pcOnline || busy === "note" || !noteBody.trim()}
          >
            {busy === "note" ? "Merapikan & Menyimpan..." : "Rapikan & Simpan ke Laptop"}
          </button>
        </form>
        {noteResult && (
          <div className="info-banner" role="status">
            {noteResult}
          </div>
        )}
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Makro Pintas Custom</h2>
        </div>
        <form className="list-stack" onSubmit={addMacro}>
          <div className="inline-row">
            <input
              type="text"
              className="composer-input"
              placeholder="Nama tombol (mis. Mode Kerja)"
              value={macroName}
              onChange={(e) => setMacroName(e.target.value)}
            />
            <input
              type="text"
              className="composer-input"
              placeholder="Perintah Gatot (mis. Buka Chrome dan Virtual Office)"
              value={macroCmd}
              onChange={(e) => setMacroCmd(e.target.value)}
            />
            <button type="submit" className="btn-secondary">
              Simpan
            </button>
          </div>
        </form>
        {macros.length === 0 ? (
          <div className="brand-sub">Belum ada makro custom.</div>
        ) : (
          <div className="list-stack">
            {macros.map((m) => (
              <div key={m.id} className="list-item">
                <div className="list-main">
                  <span className="list-title">{m.name}</span>
                  <span className="list-sub">
                    {String(m.payload?.text ?? "")}
                  </span>
                </div>
                <div className="inline-row">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={!pcOnline}
                    onClick={() => onRunChatCommand(String(m.payload?.text ?? m.name))}
                  >
                    Jalankan
                  </button>
                  <button
                    type="button"
                    className="btn-danger"
                    onClick={() => removeMacro(m.id)}
                  >
                    Hapus
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Smart Cleanup &amp; PowerShell</h2>
        </div>
        <div className="screen-actions">
          <button
            type="button"
            className="btn-secondary"
            disabled={!pcOnline || Boolean(busy)}
            onClick={() => runDeviceAction("smart_cleanup", {}, "cleanup")}
          >
            {busy === "cleanup" ? "Membersihkan..." : "Bersihkan Temp & Recycle Bin"}
          </button>
        </div>
        <form
          className="inline-row"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!shellCmd.trim()) return;
            const res = await runDeviceAction(
              "run_shell",
              { command: shellCmd.trim() },
              "shell"
            );
            if (res) {
              setShellOut(
                `Exit ${res.exit_code}\n${res.stdout || ""}${
                  res.stderr ? `\nSTDERR:\n${res.stderr}` : ""
                }`.trim()
              );
            }
          }}
        >
          <input
            type="text"
            className="composer-input mono"
            placeholder="Perintah PowerShell (mis. ipconfig atau Get-Date)"
            value={shellCmd}
            onChange={(e) => setShellCmd(e.target.value)}
            disabled={!pcOnline || Boolean(busy)}
          />
          <button
            type="submit"
            className="btn-primary"
            disabled={!pcOnline || Boolean(busy) || !shellCmd.trim()}
          >
            {busy === "shell" ? "Menjalankan..." : "Run"}
          </button>
        </form>
        {shellOut && (
          <pre className="log-row mono" style={{ margin: 0, overflowX: "auto" }}>
            {shellOut}
          </pre>
        )}
      </section>
    </>
  );
}
