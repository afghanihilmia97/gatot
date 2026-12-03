"use client";

import { useEffect, useState } from "react";

export interface BatteryInfo {
  present: boolean;
  percent: number | null;
  plugged: boolean | null;
}

export interface ProcessItem {
  pid: number;
  name: string;
  mem_mb: number;
  cpu_pct: number;
  protected?: boolean;
}

export interface ActivityItem {
  app: string;
  seconds: number;
  last_title: string;
}

export interface AuditLogEntry {
  id: string;
  device_id: string | null;
  device_name: string;
  action: string;
  detail: string;
  created_at: string;
}

export interface DiskInfo {
  mount: string;
  total_gb: number;
  free_gb: number;
  used_pct: number;
}

export interface SystemInfo {
  cpu_name?: string;
  ram_total_gb?: number;
  uptime_hours?: number;
  local_ip?: string;
  mac_address?: string;
  wifi_ssid?: string;
  monitor_count?: number;
  disks?: DiskInfo[];
  focus_active?: boolean;
  focus_remaining_min?: number;
}

export interface FleetDeviceItem {
  id: string;
  name: string;
  rawName?: string;
  displayName?: string;
  revoked?: boolean;
  os: string;
  agentVersion?: string;
  online: boolean;
  gatotUiOpen: boolean;
  metrics?: { cpu: number; mem: number } | null;
  battery?: BatteryInfo | null;
  systemInfo?: SystemInfo | null;
  lastSeenAt: string;
}

interface ScheduleRow {
  id: string;
  device_id: string;
  label: string;
  time_hhmm: string;
  kind: "command" | "power_action" | "notify_popup" | "wake";
  payload: Record<string, unknown>;
  enabled: boolean;
  last_run_date: string;
}

interface FsEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
  modified: string;
}

function formatDuration(sec: number): string {
  if (sec < 60) return `${sec} dtk`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m < 60) return `${m} mnt ${s} dtk`;
  const h = Math.floor(m / 60);
  return `${h} jam ${m % 60} mnt`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function downloadBlob(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function csvCell(val: unknown): string {
  const s = String(val ?? "");
  return `"${s.replace(/"/g, '""')}"`;
}

export function QuickControlsCard({
  deviceId,
  pcOnline,
  onUnauthorized,
}: {
  deviceId: string;
  pcOnline: boolean;
  onUnauthorized: () => void;
}) {
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [popupText, setPopupText] = useState("");

  async function runAction(kind: string, payload: Record<string, unknown>, label: string) {
    setBusy(label);
    setNotice("");
    setError("");
    try {
      const res = await fetch("/api/device-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: deviceId || undefined, kind, payload }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Aksi gagal.");
        return;
      }
      setNotice(data.message || "Aksi selesai dijalankan.");
    } catch {
      setError("Koneksi ke server terputus.");
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="side-card">
      <div className="side-header">
        <h2 className="side-title">Kontrol Daya &amp; Popup</h2>
      </div>
      <div className="screen-actions">
        <button
          type="button"
          className="btn-secondary"
          disabled={!pcOnline || Boolean(busy)}
          onClick={() => runAction("power_action", { action: "lock" }, "lock")}
        >
          {busy === "lock" ? "Mengunci..." : "Kunci Layar"}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={!pcOnline || Boolean(busy)}
          onClick={() => runAction("power_action", { action: "mute" }, "mute")}
        >
          {busy === "mute" ? "Proses..." : "Mute Audio"}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={!pcOnline || Boolean(busy)}
          onClick={() => runAction("power_action", { action: "sleep" }, "sleep")}
        >
          {busy === "sleep" ? "Sleep..." : "Sleep"}
        </button>
        <button
          type="button"
          className="btn-danger"
          disabled={!pcOnline || Boolean(busy)}
          onClick={() => {
            if (window.confirm("Yakin ingin merestart laptop ini sekarang?")) {
              runAction("power_action", { action: "restart" }, "restart");
            }
          }}
        >
          {busy === "restart" ? "Restart..." : "Restart"}
        </button>
      </div>

      <form
        className="inline-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!popupText.trim()) return;
          runAction(
            "notify_popup",
            { title: "Pesan dari Gatot Remote", message: popupText.trim() },
            "popup"
          );
          setPopupText("");
        }}
      >
        <label htmlFor="popup-msg-input" hidden>
          Pesan popup ke layar laptop
        </label>
        <input
          id="popup-msg-input"
          type="text"
          className="composer-input"
          placeholder="Kirim pesan popup ke layar laptop..."
          value={popupText}
          onChange={(e) => setPopupText(e.target.value)}
          disabled={!pcOnline || Boolean(busy)}
        />
        <button
          type="submit"
          className="btn-secondary"
          disabled={!pcOnline || Boolean(busy) || !popupText.trim()}
        >
          {busy === "popup" ? "Mengirim..." : "Kirim Popup"}
        </button>
      </form>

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
    </section>
  );
}

export function ProcessesAndActivityTab({
  deviceId,
  pcOnline,
  processes,
  activity,
  onAskAiSummary,
  onRefresh,
  onUnauthorized,
}: {
  deviceId: string;
  pcOnline: boolean;
  processes: ProcessItem[];
  activity: ActivityItem[];
  onAskAiSummary: (prompt: string) => void;
  onRefresh: () => void;
  onUnauthorized: () => void;
}) {
  const [killingPid, setKillingPid] = useState<number | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function killProc(pid: number, name: string) {
    if (!window.confirm(`Tutup aplikasi ${name} (PID ${pid}) di laptop?`)) return;
    setKillingPid(pid);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/device-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: deviceId || undefined,
          kind: "kill_process",
          payload: { pid },
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setErr(data.error || "Gagal menutup proses.");
        return;
      }
      setMsg(data.message || `Proses ${name} ditutup.`);
      setTimeout(onRefresh, 1500);
    } catch {
      setErr("Gagal menghubungi server.");
    } finally {
      setKillingPid(null);
    }
  }

  return (
    <>
      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Top Proses &amp; Pemakaian RAM</h2>
          <span className="brand-sub mono">{processes.length} proses</span>
        </div>
        {msg && (
          <div className="info-banner" role="status">
            {msg}
          </div>
        )}
        {err && (
          <div className="error-banner" role="alert">
            {err}
          </div>
        )}
        {processes.length === 0 ? (
          <div className="brand-sub">
            {pcOnline
              ? "Menunggu data proses dari GatotAgent.exe versi terbaru..."
              : "Data proses hanya tersedia saat laptop online."}
          </div>
        ) : (
          <div className="list-stack">
            {processes.map((p) => (
              <div key={p.pid} className="list-item">
                <div className="list-main">
                  <span className="list-title">{p.name}</span>
                  <span className="list-sub mono">
                    PID {p.pid} | RAM {p.mem_mb} MB | CPU {p.cpu_pct}%
                  </span>
                </div>
                <button
                  type="button"
                  className="btn-danger"
                  disabled={!pcOnline || p.protected || killingPid === p.pid}
                  onClick={() => killProc(p.pid, p.name)}
                >
                  {p.protected
                    ? "Sistem"
                    : killingPid === p.pid
                    ? "Menutup..."
                    : "Tutup"}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Aktivitas Aplikasi Hari Ini</h2>
          <div className="screen-actions">
            <button
              type="button"
              className="btn-secondary"
              disabled={activity.length === 0}
              onClick={() => {
                const header = "app,seconds,last_title";
                const rows = activity.map(
                  (a) => `${csvCell(a.app)},${a.seconds},${csvCell(a.last_title)}`
                );
                downloadBlob(
                  `gatot-activity-${new Date().toISOString().slice(0, 10)}.csv`,
                  [header, ...rows].join("\n"),
                  "text/csv;charset=utf-8"
                );
              }}
            >
              Ekspor CSV
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={activity.length === 0}
              onClick={() => {
                downloadBlob(
                  `gatot-activity-${new Date().toISOString().slice(0, 10)}.json`,
                  JSON.stringify(activity, null, 2),
                  "application/json"
                );
              }}
            >
              Ekspor JSON
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={activity.length === 0}
              onClick={() => {
                const summaryText = activity
                  .map(
                    (a) =>
                      `${a.app}: ${formatDuration(a.seconds)} (terakhir: ${
                        a.last_title || "-"
                      })`
                  )
                  .join("; ");
                onAskAiSummary(
                  `Ringkas aktivitas penggunaan laptop hari ini secara jelas dalam 3 poin berdasarkan data berikut: ${summaryText}`
                );
              }}
            >
              Ringkas dengan AI
            </button>
          </div>
        </div>
        {activity.length === 0 ? (
          <div className="brand-sub">
            Belum ada catatan aktivitas. GatotAgent mencatat jendela aktif setiap 10 detik.
          </div>
        ) : (
          <div className="list-stack">
            {activity.map((a) => (
              <div key={a.app} className="list-item">
                <div className="list-main">
                  <span className="list-title">{a.app}</span>
                  <span className="list-sub">
                    {a.last_title || "Tanpa judul jendela"}
                  </span>
                </div>
                <span className="mono list-title">{formatDuration(a.seconds)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

export function FileManagerTab({
  deviceId,
  pcOnline,
  onUnauthorized,
}: {
  deviceId: string;
  pcOnline: boolean;
  onUnauthorized: () => void;
}) {
  const [root, setRoot] = useState<"desktop" | "documents" | "downloads">("desktop");
  const [subpath, setSubpath] = useState("");
  const [entries, setEntries] = useState<FsEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<
    Array<{ root: string; name: string; path: string; size: number }>
  >([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadDir(nextRoot = root, nextSub = subpath) {
    if (!pcOnline) return;
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/device-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: deviceId || undefined,
          kind: "fs_list",
          payload: { root: nextRoot, subpath: nextSub },
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Gagal membaca folder.");
        return;
      }
      setRoot(nextRoot);
      setSubpath(data.subpath || "");
      setEntries(Array.isArray(data.entries) ? data.entries : []);
    } catch {
      setError("Gagal menghubungi server file.");
    } finally {
      setLoading(false);
    }
  }

  async function downloadFile(entry: { name: string; path: string }, overrideRoot?: string) {
    setError("");
    setNotice(`Mengunduh ${entry.name}...`);
    try {
      const res = await fetch("/api/device-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: deviceId || undefined,
          kind: "fs_download",
          payload: { root: overrideRoot || root, subpath: entry.path },
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setNotice("");
        setError(data.error || "Gagal mengunduh file.");
        return;
      }
      const link = document.createElement("a");
      link.href = `data:application/octet-stream;base64,${data.content_base64}`;
      link.download = data.name || entry.name;
      link.click();
      setNotice(`File ${entry.name} berhasil diunduh.`);
    } catch {
      setNotice("");
      setError("Gagal mengunduh file.");
    }
  }

  async function searchFiles(e: React.FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim() || !pcOnline) return;
    setSearching(true);
    setError("");
    setSearchResults([]);
    try {
      const res = await fetch("/api/device-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: deviceId || undefined,
          kind: "fs_search",
          payload: { query: searchQuery.trim() },
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Pencarian gagal.");
        return;
      }
      setSearchResults(Array.isArray(data.matches) ? data.matches : []);
      if (!data.matches || data.matches.length === 0) {
        setNotice(`Tidak ditemukan file cocok dengan "${searchQuery.trim()}".`);
      }
    } catch {
      setError("Gagal mencari file.");
    } finally {
      setSearching(false);
    }
  }

  async function backupCurrentFolder() {
    if (!pcOnline) return;
    setBackingUp(true);
    setError("");
    setNotice("Mengompres folder ke ZIP...");
    try {
      const res = await fetch("/api/device-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: deviceId || undefined,
          kind: "fs_backup_zip",
          payload: { root, subpath },
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setNotice("");
        setError(data.error || "Backup folder gagal.");
        return;
      }
      const link = document.createElement("a");
      link.href = `data:application/zip;base64,${data.content_base64}`;
      link.download = data.name || "gatot-backup.zip";
      link.click();
      setNotice(`Backup selesai (${data.file_count} file, ${formatBytes(data.size)}).`);
    } catch {
      setNotice("");
      setError("Gagal membuat backup ZIP.");
    } finally {
      setBackingUp(false);
    }
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 2_500_000) {
      setError("Ukuran file maksimal 2.5 MB.");
      return;
    }
    setUploading(true);
    setError("");
    setNotice("");
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = "";
      for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const b64 = btoa(binary);
      const res = await fetch("/api/device-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: deviceId || undefined,
          kind: "fs_upload",
          payload: {
            root,
            subpath,
            filename: file.name,
            content_base64: b64,
          },
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Upload gagal.");
        return;
      }
      setNotice(`File ${file.name} tersimpan di laptop.`);
      loadDir(root, subpath);
    } catch {
      setError("Gagal mengunggah file ke laptop.");
    } finally {
      setUploading(false);
    }
  }

  const parentSubpath = subpath.includes("/")
    ? subpath.split("/").slice(0, -1).join("/")
    : "";

  const [clipText, setClipText] = useState("");
  const [clipBusy, setClipBusy] = useState("");
  const [clipMsg, setClipMsg] = useState("");
  const [clipErr, setClipErr] = useState("");

  async function pullClipboard() {
    setClipBusy("get");
    setClipMsg("");
    setClipErr("");
    try {
      const res = await fetch("/api/device-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: deviceId || undefined,
          kind: "clipboard_get",
          payload: {},
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setClipErr(data.error || "Gagal membaca clipboard laptop.");
        return;
      }
      setClipText(String(data.text ?? ""));
      if (data.text && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(String(data.text)).catch(() => {});
        setClipMsg("Isi clipboard laptop diambil dan disalin ke perangkat ini.");
      } else {
        setClipMsg("Isi clipboard laptop berhasil diambil.");
      }
    } catch {
      setClipErr("Gagal menghubungi clipboard laptop.");
    } finally {
      setClipBusy("");
    }
  }

  async function pushClipboard() {
    if (!clipText.trim()) return;
    setClipBusy("set");
    setClipMsg("");
    setClipErr("");
    try {
      const res = await fetch("/api/device-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: deviceId || undefined,
          kind: "clipboard_set",
          payload: { text: clipText },
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setClipErr(data.error || "Gagal mengirim ke clipboard laptop.");
        return;
      }
      setClipMsg(data.message || "Teks disalin ke clipboard laptop.");
    } catch {
      setClipErr("Gagal mengirim clipboard.");
    } finally {
      setClipBusy("");
    }
  }

  return (
    <>
    <section className="side-card">
      <div className="side-header">
        <h2 className="side-title">Clipboard Sync (HP dan Laptop)</h2>
      </div>
      <div className="field-group">
        <label htmlFor="clip-textarea" className="field-label">
          Teks Clipboard
        </label>
        <input
          id="clip-textarea"
          type="text"
          className="text-input"
          placeholder="Tempel teks/link di sini untuk dikirim ke clipboard laptop..."
          value={clipText}
          onChange={(e) => setClipText(e.target.value)}
          disabled={!pcOnline || Boolean(clipBusy)}
        />
      </div>
      {clipMsg && (
        <div className="info-banner" role="status">
          {clipMsg}
        </div>
      )}
      {clipErr && (
        <div className="error-banner" role="alert">
          {clipErr}
        </div>
      )}
      <div className="screen-actions">
        <button
          type="button"
          className="btn-primary"
          disabled={!pcOnline || Boolean(clipBusy) || !clipText.trim()}
          onClick={pushClipboard}
        >
          {clipBusy === "set" ? "Mengirim..." : "Kirim ke Laptop"}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={!pcOnline || Boolean(clipBusy)}
          onClick={pullClipboard}
        >
          {clipBusy === "get" ? "Mengambil..." : "Ambil dari Laptop"}
        </button>
      </div>
    </section>

    <section className="side-card">
      <div className="side-header">
        <h2 className="side-title">File Manager Laptop</h2>
        <span className="brand-sub mono">
          {root}/{subpath}
        </span>
      </div>

      <div className="screen-actions">
        {(["desktop", "documents", "downloads"] as const).map((r) => (
          <button
            key={r}
            type="button"
            className="btn-secondary"
            aria-pressed={root === r}
            disabled={!pcOnline || loading}
            onClick={() => loadDir(r, "")}
          >
            {r[0].toUpperCase() + r.slice(1)}
          </button>
        ))}
        {subpath && (
          <button
            type="button"
            className="btn-secondary"
            disabled={!pcOnline || loading}
            onClick={() => loadDir(root, parentSubpath)}
          >
            Naik Folder
          </button>
        )}
        <label className="btn-primary" htmlFor="upload-to-pc">
          {uploading ? "Mengunggah..." : "Upload ke Laptop"}
        </label>
        <input
          id="upload-to-pc"
          type="file"
          hidden
          disabled={!pcOnline || uploading}
          onChange={handleUpload}
        />
        <button
          type="button"
          className="btn-secondary"
          disabled={!pcOnline || backingUp}
          onClick={backupCurrentFolder}
        >
          {backingUp ? "Membackup..." : "Backup Folder (.zip)"}
        </button>
      </div>

      <form className="inline-row" onSubmit={searchFiles}>
        <input
          type="text"
          className="composer-input"
          placeholder="Cari nama file di Desktop/Documents/Downloads..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          disabled={!pcOnline || searching}
        />
        <button
          type="submit"
          className="btn-secondary"
          disabled={!pcOnline || searching || searchQuery.trim().length < 2}
        >
          {searching ? "Mencari..." : "Cari File"}
        </button>
      </form>

      {searchResults.length > 0 && (
        <div className="list-stack">
          <div className="brand-sub mono">
            Hasil pencarian ({searchResults.length}):
          </div>
          {searchResults.map((m, idx) => (
            <div key={`${m.root}-${m.path}-${idx}`} className="list-item">
              <div className="list-main">
                <span className="list-title">{m.name}</span>
                <span className="list-sub mono">
                  {m.root}/{m.path} ({formatBytes(m.size)})
                </span>
              </div>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => downloadFile(m, m.root)}
              >
                Unduh
              </button>
            </div>
          ))}
        </div>
      )}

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

      {loading ? (
        <div className="brand-sub">Memuat isi folder laptop...</div>
      ) : entries.length === 0 ? (
        <div className="brand-sub">
          {pcOnline
            ? "Klik Desktop, Documents, atau Downloads untuk melihat file di laptop."
            : "File Manager hanya tersedia saat laptop online."}
        </div>
      ) : (
        <div className="list-stack">
          {entries.map((entry) => (
            <div key={entry.path} className="list-item">
              <div className="list-main">
                <span className="list-title">
                  {entry.is_dir ? `[Folder] ${entry.name}` : entry.name}
                </span>
                <span className="list-sub mono">
                  {entry.is_dir ? "Direktori" : formatBytes(entry.size)}
                </span>
              </div>
              {entry.is_dir ? (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => loadDir(root, entry.path)}
                >
                  Buka
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => downloadFile(entry)}
                >
                  Unduh
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
    </>
  );
}

export function FleetAndAlertsTab({
  devices,
  selectedDeviceId,
  auditLogs,
  onSelectDevice,
  onRefresh,
  onUnauthorized,
}: {
  devices: FleetDeviceItem[];
  selectedDeviceId: string;
  auditLogs: AuditLogEntry[];
  onSelectDevice: (id: string) => void;
  onRefresh: () => void;
  onUnauthorized: () => void;
}) {
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState("");
  const [fleetMsg, setFleetMsg] = useState("");

  const [broadcastText, setBroadcastText] = useState("");
  const [broadcastBusy, setBroadcastBusy] = useState(false);
  const [broadcastMsg, setBroadcastMsg] = useState("");

  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  const [schedLabel, setSchedLabel] = useState("");
  const [schedTime, setSchedTime] = useState("08:00");
  const [schedKind, setSchedKind] = useState<"command" | "power_action" | "wake" | "notify_popup">("command");
  const [schedValue, setSchedValue] = useState("");
  const [schedMsg, setSchedMsg] = useState("");

  const [latestRelease, setLatestRelease] = useState<{
    latestVersion: string;
    releaseUrl: string;
    hasRelease: boolean;
  } | null>(null);

  const [botToken, setBotToken] = useState("");
  const [chatId, setChatId] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [ramThreshold, setRamThreshold] = useState(90);
  const [diskThreshold, setDiskThreshold] = useState(90);
  const [safeWifi, setSafeWifi] = useState("");
  const [alertOnOnline, setAlertOnOnline] = useState(true);
  const [alertOnBatteryFull, setAlertOnBatteryFull] = useState(true);
  const [savingAlert, setSavingAlert] = useState(false);
  const [alertMsg, setAlertMsg] = useState("");
  const [registeringTg, setRegisteringTg] = useState(false);
  const [wolMac, setWolMac] = useState("");
  const [wolMsg, setWolMsg] = useState("");
  const [updatingOta, setUpdatingOta] = useState(false);
  const [otaMsg, setOtaMsg] = useState("");

  async function loadSchedules() {
    const res = await fetch("/api/schedules", { cache: "no-store" });
    if (res.ok) {
      const d = await res.json();
      setSchedules(Array.isArray(d.schedules) ? d.schedules : []);
    }
  }

  useEffect(() => {
    fetch("/api/alerts", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.settings) return;
        setBotToken(d.settings.telegram_bot_token || "");
        setChatId(d.settings.telegram_chat_id || "");
        setWebhookUrl(d.settings.webhook_url || "");
        setRamThreshold(Number(d.settings.ram_threshold ?? 90));
        setDiskThreshold(Number(d.settings.disk_threshold ?? 90));
        setSafeWifi(d.settings.safe_wifi_ssid || "");
        setAlertOnOnline(Boolean(d.settings.alert_on_online));
        setAlertOnBatteryFull(Boolean(d.settings.alert_on_battery_full ?? true));
      })
      .catch(() => {});
    fetch("/api/agent/version", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.latestVersion) setLatestRelease(d);
      })
      .catch(() => {});
    loadSchedules().catch(() => {});
  }, []);

  async function runBroadcast(kind: "power_action" | "notify_popup" | "wake", payload: Record<string, unknown>) {
    setBroadcastBusy(true);
    setBroadcastMsg("");
    try {
      const res = await fetch("/api/broadcast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, payload }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      setBroadcastMsg(data.message || data.error || "Selesai.");
    } finally {
      setBroadcastBusy(false);
    }
  }

  async function addSchedule(e: React.FormEvent) {
    e.preventDefault();
    setSchedMsg("");
    const devId = selectedDeviceId || devices[0]?.id || "";
    if (!devId) {
      setSchedMsg("Pilih laptop terlebih dahulu.");
      return;
    }
    const payload =
      schedKind === "command"
        ? { text: schedValue.trim() || schedLabel }
        : schedKind === "power_action"
        ? { action: schedValue.trim() || "sleep" }
        : schedKind === "notify_popup"
        ? { title: "Jadwal Gatot", message: schedValue.trim() || schedLabel }
        : {};
    const res = await fetch("/api/schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId: devId,
        label: schedLabel.trim(),
        time_hhmm: schedTime,
        kind: schedKind,
        payload,
      }),
    });
    if (res.status === 401) {
      onUnauthorized();
      return;
    }
    const data = await res.json();
    if (!res.ok) {
      setSchedMsg(data.error || "Gagal menambah jadwal.");
      return;
    }
    setSchedLabel("");
    setSchedValue("");
    setSchedMsg("Jadwal harian berhasil disimpan (WIB).");
    loadSchedules();
  }

  async function removeSchedule(id: string) {
    const res = await fetch(`/api/schedules?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) loadSchedules();
  }

  async function patchDevice(
    deviceId: string,
    body: { displayName?: string; revoked?: boolean }
  ) {
    setFleetMsg("");
    const res = await fetch("/api/devices", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId, ...body }),
    });
    if (res.status === 401) {
      onUnauthorized();
      return;
    }
    if (res.ok) {
      setRenameId(null);
      setFleetMsg("Pengaturan laptop diperbarui.");
      onRefresh();
    }
  }

  async function saveAlerts(sendTest: boolean) {
    setSavingAlert(true);
    setAlertMsg("");
    try {
      const res = await fetch("/api/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          telegram_bot_token: botToken,
          telegram_chat_id: chatId,
          webhook_url: webhookUrl,
          ram_threshold: ramThreshold,
          disk_threshold: diskThreshold,
          safe_wifi_ssid: safeWifi,
          alert_on_online: alertOnOnline,
          alert_on_battery_full: alertOnBatteryFull,
          sendTest,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setAlertMsg(data.error || "Gagal menyimpan.");
        return;
      }
      setAlertMsg(
        sendTest
          ? data.testSent
            ? "Tersimpan dan pesan tes berhasil dikirim."
            : "Tersimpan, tetapi pesan tes gagal terkirim (cek token/URL)."
          : "Pengaturan notifikasi tersimpan."
      );
    } finally {
      setSavingAlert(false);
    }
  }

  return (
    <>
      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Semua Laptop ({devices.length})</h2>
        </div>
        {fleetMsg && (
          <div className="info-banner" role="status">
            {fleetMsg}
          </div>
        )}
        {devices.length === 0 ? (
          <div className="brand-sub">Belum ada laptop yang terdaftar.</div>
        ) : (
          <div className="list-stack">
            {devices.map((dev) => (
              <div key={dev.id} className="list-item">
                <div className="list-main">
                  <span className="list-title">
                    {dev.name} ({dev.revoked ? "Revoked" : dev.online ? "Online" : "Offline"})
                  </span>
                  <span className="list-sub mono">
                    {dev.os} | v{dev.agentVersion || "2.0.0"}
                    {dev.metrics
                      ? ` | CPU ${dev.metrics.cpu}% | RAM ${dev.metrics.mem}%`
                      : ""}
                    {dev.battery?.present && dev.battery.percent !== null
                      ? ` | Bat ${dev.battery.percent}%`
                      : ""}
                  </span>
                  {renameId === dev.id && (
                    <div className="inline-row">
                      <input
                        type="text"
                        className="composer-input"
                        placeholder="Nama baru laptop..."
                        value={renameVal}
                        onChange={(e) => setRenameVal(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => patchDevice(dev.id, { displayName: renameVal })}
                      >
                        Simpan
                      </button>
                    </div>
                  )}
                </div>
                <div className="inline-row">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => onSelectDevice(dev.id)}
                  >
                    Pilih
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      setRenameId(dev.id);
                      setRenameVal(dev.name);
                    }}
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    className={dev.revoked ? "btn-primary" : "btn-danger"}
                    onClick={() => patchDevice(dev.id, { revoked: !dev.revoked })}
                  >
                    {dev.revoked ? "Aktifkan" : "Cabut Akses"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {latestRelease && (
          <div className="info-banner list-stack">
            <div className="inline-row">
              <span className="mono">
                Versi agent terbaru: v{latestRelease.latestVersion}
              </span>
              <a
                href={latestRelease.releaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary"
              >
                GitHub Releases
              </a>
              <button
                type="button"
                className="btn-primary"
                disabled={updatingOta}
                onClick={async () => {
                  setUpdatingOta(true);
                  setOtaMsg("Mengunduh & memverifikasi SHA-256 di laptop...");
                  try {
                    const res = await fetch("/api/device-action", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        deviceId: selectedDeviceId || undefined,
                        kind: "self_update",
                        payload: {},
                      }),
                    });
                    const d = await res.json().catch(() => ({}));
                    setOtaMsg(d.message || d.error || "Selesai.");
                  } finally {
                    setUpdatingOta(false);
                  }
                }}
              >
                {updatingOta ? "Updating..." : "Update Agent (OTA)"}
              </button>
            </div>
            {otaMsg && <div className="brand-sub">{otaMsg}</div>}
          </div>
        )}
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Broadcast ke Semua Laptop Online</h2>
        </div>
        <div className="screen-actions">
          <button
            type="button"
            className="btn-secondary"
            disabled={broadcastBusy}
            onClick={() => runBroadcast("power_action", { action: "lock" })}
          >
            Kunci Semua
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={broadcastBusy}
            onClick={() => runBroadcast("power_action", { action: "mute" })}
          >
            Mute Semua
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={broadcastBusy}
            onClick={() => runBroadcast("wake", {})}
          >
            Buka Gatot Semua
          </button>
        </div>
        <form
          className="inline-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!broadcastText.trim()) return;
            runBroadcast("notify_popup", {
              title: "Broadcast Gatot",
              message: broadcastText.trim(),
            });
            setBroadcastText("");
          }}
        >
          <input
            type="text"
            className="composer-input"
            placeholder="Kirim popup ke semua laptop online..."
            value={broadcastText}
            onChange={(e) => setBroadcastText(e.target.value)}
            disabled={broadcastBusy}
          />
          <button
            type="submit"
            className="btn-primary"
            disabled={broadcastBusy || !broadcastText.trim()}
          >
            Broadcast
          </button>
        </form>
        {broadcastMsg && (
          <div className="info-banner" role="status">
            {broadcastMsg}
          </div>
        )}
        <form
          className="inline-row"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!wolMac.trim()) return;
            setWolMsg("Mengirim Magic Packet Wake-on-LAN...");
            const res = await fetch("/api/device-action", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                deviceId: selectedDeviceId || undefined,
                kind: "wol_wake",
                payload: { mac: wolMac.trim() },
              }),
            });
            const data = await res.json().catch(() => ({}));
            setWolMsg(data.message || data.error || "Selesai.");
          }}
        >
          <input
            type="text"
            className="composer-input mono"
            placeholder="Wake-on-LAN MAC (mis. AA:BB:CC:DD:EE:FF)"
            value={wolMac}
            onChange={(e) => setWolMac(e.target.value)}
          />
          <button type="submit" className="btn-secondary" disabled={!wolMac.trim()}>
            Bangunkan (WoL)
          </button>
        </form>
        {wolMsg && (
          <div className="info-banner" role="status">
            {wolMsg}
          </div>
        )}
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Jadwal Otomatis Harian (WIB)</h2>
        </div>
        <form className="list-stack" onSubmit={addSchedule}>
          <div className="inline-row">
            <input
              type="text"
              className="composer-input"
              placeholder="Nama jadwal (mis. Buka Workspace Pagi)"
              value={schedLabel}
              onChange={(e) => setSchedLabel(e.target.value)}
              required
            />
            <input
              type="time"
              className="device-select"
              value={schedTime}
              onChange={(e) => setSchedTime(e.target.value)}
              required
            />
          </div>
          <div className="inline-row">
            <select
              className="device-select"
              value={schedKind}
              onChange={(e) =>
                setSchedKind(
                  e.target.value as
                    | "command"
                    | "power_action"
                    | "wake"
                    | "notify_popup"
                )
              }
            >
              <option value="command">Perintah AI Gatot</option>
              <option value="power_action">Aksi Daya (lock/sleep/mute)</option>
              <option value="notify_popup">Popup Pengingat</option>
              <option value="wake">Buka Gatot Desktop</option>
            </select>
            {schedKind !== "wake" && (
              <input
                type="text"
                className="composer-input"
                placeholder={
                  schedKind === "power_action"
                    ? "lock / sleep / mute"
                    : "Isi perintah atau pesan..."
                }
                value={schedValue}
                onChange={(e) => setSchedValue(e.target.value)}
              />
            )}
            <button type="submit" className="btn-primary">
              Tambah Jadwal
            </button>
          </div>
        </form>
        {schedMsg && (
          <div className="info-banner" role="status">
            {schedMsg}
          </div>
        )}
        {schedules.length === 0 ? (
          <div className="brand-sub">Belum ada jadwal otomatis.</div>
        ) : (
          <div className="list-stack">
            {schedules.map((s) => (
              <div key={s.id} className="list-item">
                <div className="list-main">
                  <span className="list-title">
                    {s.time_hhmm} WIB - {s.label}
                  </span>
                  <span className="list-sub mono">
                    {s.kind}
                    {s.last_run_date ? ` | Terakhir jalan: ${s.last_run_date}` : ""}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn-danger"
                  onClick={() => removeSchedule(s.id)}
                >
                  Hapus
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Notifikasi Telegram / Webhook</h2>
        </div>
        <div className="field-group">
          <label htmlFor="tg-token" className="field-label">
            Telegram Bot Token (Opsional)
          </label>
          <input
            id="tg-token"
            type="password"
            className="text-input"
            placeholder="123456:ABC-DEF..."
            value={botToken}
            onChange={(e) => setBotToken(e.target.value)}
          />
        </div>
        <div className="field-group">
          <label htmlFor="tg-chat" className="field-label">
            Telegram Chat ID (Opsional)
          </label>
          <input
            id="tg-chat"
            type="text"
            className="text-input"
            placeholder="Contoh: 987654321"
            value={chatId}
            onChange={(e) => setChatId(e.target.value)}
          />
        </div>
        <div className="field-group">
          <label htmlFor="wh-url" className="field-label">
            Discord / Webhook URL (Opsional)
          </label>
          <input
            id="wh-url"
            type="url"
            className="text-input"
            placeholder="https://discord.com/api/webhooks/..."
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
          />
        </div>
        <div className="field-group">
          <label htmlFor="safe-wifi" className="field-label">
            Geofence Wi-Fi Zona Aman (Opsional, contoh: WiFi_Kantor)
          </label>
          <input
            id="safe-wifi"
            type="text"
            className="text-input"
            placeholder="Kosongkan jika tidak perlu alert ganti Wi-Fi"
            value={safeWifi}
            onChange={(e) => setSafeWifi(e.target.value)}
          />
        </div>
        <div className="inline-row">
          <label htmlFor="ram-limit" className="field-label">
            Alert RAM &gt;= (%)
          </label>
          <input
            id="ram-limit"
            type="number"
            min={50}
            max={99}
            className="device-select"
            value={ramThreshold}
            onChange={(e) => setRamThreshold(Number(e.target.value))}
          />
          <label htmlFor="disk-limit" className="field-label">
            Alert Disk &gt;= (%)
          </label>
          <input
            id="disk-limit"
            type="number"
            min={50}
            max={99}
            className="device-select"
            value={diskThreshold}
            onChange={(e) => setDiskThreshold(Number(e.target.value))}
          />
        </div>
        <div className="inline-row">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={alertOnOnline}
              onChange={(e) => setAlertOnOnline(e.target.checked)}
            />
            <span>Kabari saat laptop online</span>
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={alertOnBatteryFull}
              onChange={(e) => setAlertOnBatteryFull(e.target.checked)}
            />
            <span>Alert baterai penuh (&gt;=95%)</span>
          </label>
        </div>
        {alertMsg && (
          <div className="info-banner" role="status">
            {alertMsg}
          </div>
        )}
        <div className="screen-actions">
          <button
            type="button"
            className="btn-primary"
            disabled={savingAlert}
            onClick={() => saveAlerts(false)}
          >
            {savingAlert ? "Menyimpan..." : "Simpan Pengaturan"}
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={savingAlert}
            onClick={() => saveAlerts(true)}
          >
            Simpan &amp; Tes Kirim
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={savingAlert || registeringTg}
            onClick={async () => {
              setRegisteringTg(true);
              setAlertMsg("");
              try {
                const res = await fetch("/api/telegram", { method: "PUT" });
                if (res.status === 401) {
                  onUnauthorized();
                  return;
                }
                const data = await res.json();
                setAlertMsg(
                  res.ok
                    ? data.message || "Bot Telegram 2 arah aktif."
                    : data.error || "Gagal mengaktifkan bot Telegram."
                );
              } catch {
                setAlertMsg("Gagal menghubungi endpoint Telegram.");
              } finally {
                setRegisteringTg(false);
              }
            }}
          >
            {registeringTg ? "Mendaftarkan..." : "Aktifkan Bot Telegram 2 Arah"}
          </button>
        </div>
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Audit Log Perintah</h2>
          <div className="screen-actions">
            <span className="brand-sub mono">{auditLogs.length} entri</span>
            <button
              type="button"
              className="btn-secondary"
              disabled={auditLogs.length === 0}
              onClick={() => {
                const header = "created_at,device_name,action,detail";
                const rows = auditLogs.map(
                  (l) =>
                    `${csvCell(l.created_at)},${csvCell(l.device_name)},${csvCell(
                      l.action
                    )},${csvCell(l.detail)}`
                );
                downloadBlob(
                  `gatot-audit-${new Date().toISOString().slice(0, 10)}.csv`,
                  [header, ...rows].join("\n"),
                  "text/csv;charset=utf-8"
                );
              }}
            >
              Ekspor CSV
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={auditLogs.length === 0}
              onClick={() => {
                downloadBlob(
                  `gatot-audit-${new Date().toISOString().slice(0, 10)}.json`,
                  JSON.stringify(auditLogs, null, 2),
                  "application/json"
                );
              }}
            >
              Ekspor JSON
            </button>
          </div>
        </div>
        {auditLogs.length === 0 ? (
          <div className="brand-sub">Belum ada riwayat perintah tercatat.</div>
        ) : (
          <div className="log-list">
            {auditLogs.map((log) => (
              <div key={log.id} className="log-row mono">
                <strong>[{log.action}]</strong> {log.device_name}: {log.detail}
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
