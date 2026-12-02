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

export interface FleetDeviceItem {
  id: string;
  name: string;
  rawName?: string;
  displayName?: string;
  revoked?: boolean;
  os: string;
  online: boolean;
  gatotUiOpen: boolean;
  metrics?: { cpu: number; mem: number } | null;
  battery?: BatteryInfo | null;
  lastSeenAt: string;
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

  async function downloadFile(entry: FsEntry) {
    setError("");
    setNotice(`Mengunduh ${entry.name}...`);
    try {
      const res = await fetch("/api/device-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: deviceId || undefined,
          kind: "fs_download",
          payload: { root, subpath: entry.path },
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

  return (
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
      </div>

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
  );
}

export function FleetAndAlertsTab({
  devices,
  auditLogs,
  onSelectDevice,
  onRefresh,
  onUnauthorized,
}: {
  devices: FleetDeviceItem[];
  auditLogs: AuditLogEntry[];
  onSelectDevice: (id: string) => void;
  onRefresh: () => void;
  onUnauthorized: () => void;
}) {
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState("");
  const [fleetMsg, setFleetMsg] = useState("");

  const [botToken, setBotToken] = useState("");
  const [chatId, setChatId] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [ramThreshold, setRamThreshold] = useState(90);
  const [alertOnOnline, setAlertOnOnline] = useState(true);
  const [savingAlert, setSavingAlert] = useState(false);
  const [alertMsg, setAlertMsg] = useState("");

  useEffect(() => {
    fetch("/api/alerts", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.settings) return;
        setBotToken(d.settings.telegram_bot_token || "");
        setChatId(d.settings.telegram_chat_id || "");
        setWebhookUrl(d.settings.webhook_url || "");
        setRamThreshold(Number(d.settings.ram_threshold ?? 90));
        setAlertOnOnline(Boolean(d.settings.alert_on_online));
      })
      .catch(() => {});
  }, []);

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
          alert_on_online: alertOnOnline,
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
                    {dev.os}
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
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={alertOnOnline}
              onChange={(e) => setAlertOnOnline(e.target.checked)}
            />
            <span>Kabari saat laptop online</span>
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
        </div>
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Audit Log Perintah</h2>
          <span className="brand-sub mono">{auditLogs.length} entri</span>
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
