"use client";

import { useCallback, useEffect, useState } from "react";
import type { FleetDeviceItem } from "./FleetPanels";

interface RuleRow {
  id: string;
  device_id: string;
  name: string;
  condition_type: "battery_below" | "ram_above" | "cpu_above";
  threshold: number;
  action_kind: "power_action" | "notify_popup" | "cleanup";
  action_payload: Record<string, unknown>;
  enabled: boolean;
  last_triggered_at: string | null;
}

interface QueuedRow {
  id: string;
  device_id: string;
  kind: string;
  payload: Record<string, unknown>;
  status: string;
  created_at: string;
}

interface WingetUpgradeItem {
  name: string;
  id: string;
  version: string;
  available: string;
}

export function ProAiPanel({
  deviceId,
  pcOnline,
  devices,
  clipboardHistory,
  isViewer,
  onUnauthorized,
}: {
  deviceId: string;
  pcOnline: boolean;
  devices: FleetDeviceItem[];
  clipboardHistory: Array<{ text: string; ts: string }>;
  isViewer: boolean;
  onUnauthorized: () => void;
}) {
  // 0. Anti-Theft Lost Mode
  const [lostBusy, setLostBusy] = useState(false);
  const [lostResult, setLostResult] = useState<{
    message?: string;
    photo?: { mime: string; image_base64: string; width: number; height: number } | null;
    location?: { maps_url?: string; city?: string; wifi_ssid?: string } | null;
  } | null>(null);
  const [lostErr, setLostErr] = useState("");
  const [clipMsg, setClipMsg] = useState("");
  // 1. Computer-Use Agent
  const [cuGoal, setCuGoal] = useState("");
  const [cuMaxSteps, setCuMaxSteps] = useState(3);
  const [cuBusy, setCuBusy] = useState(false);
  const [cuSteps, setCuSteps] = useState<string[]>([]);
  const [cuStatus, setCuStatus] = useState("");
  const [cuErr, setCuErr] = useState("");

  // 2. Second Brain RAG
  const [ragQuery, setRagQuery] = useState("");
  const [ragBusy, setRagBusy] = useState(false);
  const [ragReply, setRagReply] = useState("");
  const [ragSources, setRagSources] = useState<string[]>([]);
  const [ragErr, setRagErr] = useState("");

  // 3. AI Daily Briefing
  const [briefBusy, setBriefBusy] = useState(false);
  const [briefText, setBriefText] = useState("");
  const [briefNotice, setBriefNotice] = useState("");
  const [briefErr, setBriefErr] = useState("");

  // 4. AI Watchdog
  const [wdMode, setWdMode] = useState<"process_exit" | "cpu_idle">("process_exit");
  const [wdProcess, setWdProcess] = useState("");
  const [wdMinutes, setWdMinutes] = useState(30);
  const [wdBusy, setWdBusy] = useState(false);
  const [wdMsg, setWdMsg] = useState("");
  const [wdErr, setWdErr] = useState("");

  // 5. Remote Software Manager (winget)
  const [wgLoading, setWgLoading] = useState(false);
  const [wgApps, setWgApps] = useState<WingetUpgradeItem[]>([]);
  const [wgPkgId, setWgPkgId] = useState("");
  const [wgBusyId, setWgBusyId] = useState("");
  const [wgMsg, setWgMsg] = useState("");
  const [wgErr, setWgErr] = useState("");

  // 6. Smart Automation Rules
  const [rules, setRules] = useState<RuleRow[]>([]);
  const [ruleName, setRuleName] = useState("");
  const [ruleCond, setRuleCond] = useState<"battery_below" | "ram_above" | "cpu_above">("battery_below");
  const [ruleThreshold, setRuleThreshold] = useState(20);
  const [ruleAction, setRuleAction] = useState<"notify_popup" | "cleanup" | "power_action">("notify_popup");
  const [ruleActionDetail, setRuleActionDetail] = useState("");
  const [ruleMsg, setRuleMsg] = useState("");

  // 7. Offline Queue
  const [queueItems, setQueueItems] = useState<QueuedRow[]>([]);
  const [qKind, setQKind] = useState<"command" | "power_action" | "notify_popup" | "cleanup">("command");
  const [qText, setQText] = useState("");
  const [qMsg, setQMsg] = useState("");

  // 8. Cross-Laptop Transfer
  const [srcDevId, setSrcDevId] = useState("");
  const [dstDevId, setDstDevId] = useState("");
  const [xferMode, setXferMode] = useState<"clipboard" | "file">("clipboard");
  const [xferRoot, setXferRoot] = useState<"desktop" | "documents" | "downloads">("desktop");
  const [xferSubpath, setXferSubpath] = useState("");
  const [xferBusy, setXferBusy] = useState(false);
  const [xferMsg, setXferMsg] = useState("");
  const [xferErr, setXferErr] = useState("");

  const loadRulesAndQueue = useCallback(async () => {
    const qs = deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : "";
    const [rRes, qRes] = await Promise.all([
      fetch(`/api/rules${qs}`, { cache: "no-store" }).catch(() => null),
      fetch(`/api/queue${qs}`, { cache: "no-store" }).catch(() => null),
    ]);
    if (rRes?.status === 401 || qRes?.status === 401) {
      onUnauthorized();
      return;
    }
    if (rRes?.ok) {
      const rd = await rRes.json().catch(() => ({}));
      if (Array.isArray(rd.rules)) setRules(rd.rules);
    }
    if (qRes?.ok) {
      const qd = await qRes.json().catch(() => ({}));
      if (Array.isArray(qd.items)) setQueueItems(qd.items);
    }
  }, [deviceId, onUnauthorized]);

  useEffect(() => {
    loadRulesAndQueue();
  }, [loadRulesAndQueue]);

  useEffect(() => {
    if (devices.length >= 2 && !srcDevId && !dstDevId) {
      setSrcDevId(devices[0].id);
      setDstDevId(devices[1].id);
    }
  }, [devices, srcDevId, dstDevId]);

  async function runComputerUse(e: React.FormEvent) {
    e.preventDefault();
    if (!cuGoal.trim()) return;
    setCuBusy(true);
    setCuErr("");
    setCuStatus("");
    setCuSteps([]);
    try {
      const res = await fetch("/api/computer-use", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: deviceId || undefined,
          goal: cuGoal.trim(),
          maxSteps: cuMaxSteps,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setCuErr(data.error || "Computer-Use Agent gagal.");
        return;
      }
      setCuSteps(Array.isArray(data.steps) ? data.steps : []);
      setCuStatus(data.message || data.status || "Selesai.");
    } catch {
      setCuErr("Koneksi terputus saat menjalankan Computer-Use Agent.");
    } finally {
      setCuBusy(false);
    }
  }

  async function askSecondBrain(e: React.FormEvent) {
    e.preventDefault();
    if (!ragQuery.trim()) return;
    setRagBusy(true);
    setRagErr("");
    setRagReply("");
    setRagSources([]);
    try {
      const res = await fetch("/api/second-brain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: deviceId || undefined,
          query: ragQuery.trim(),
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setRagErr(data.error || "Pencarian dokumen gagal.");
        return;
      }
      setRagReply(data.reply || "");
      setRagSources(Array.isArray(data.sources) ? data.sources : []);
    } catch {
      setRagErr("Gagal menghubungi endpoint Second Brain.");
    } finally {
      setRagBusy(false);
    }
  }

  async function runBriefing(sendToTelegram: boolean) {
    setBriefBusy(true);
    setBriefErr("");
    setBriefNotice("");
    try {
      const res = await fetch("/api/briefing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sendToTelegram }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setBriefErr(data.error || "Gagal membuat Daily Briefing.");
        return;
      }
      setBriefText(data.briefing || "");
      if (sendToTelegram) {
        setBriefNotice(
          data.telegramSent
            ? "Briefing selesai dan sudah dikirim ke Telegram/Webhook."
            : "Briefing selesai dibuat, tetapi Telegram/Webhook belum dikonfigurasi."
        );
      }
    } catch {
      setBriefErr("Gagal menghubungi endpoint Daily Briefing.");
    } finally {
      setBriefBusy(false);
    }
  }

  async function startWatchdog(e: React.FormEvent) {
    e.preventDefault();
    setWdBusy(true);
    setWdMsg("");
    setWdErr("");
    try {
      const res = await fetch("/api/device-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: deviceId || undefined,
          kind: "watchdog",
          payload: {
            mode: wdMode,
            process_name: wdMode === "process_exit" ? wdProcess.trim() : "",
            duration_min: wdMinutes,
          },
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setWdErr(data.error || "Gagal mengaktifkan Watchdog.");
        return;
      }
      setWdMsg(data.message || "AI Watchdog aktif di latar belakang laptop.");
    } catch {
      setWdErr("Gagal menghubungi server Watchdog.");
    } finally {
      setWdBusy(false);
    }
  }

  async function loadWingetUpgrades() {
    setWgLoading(true);
    setWgErr("");
    setWgMsg("");
    try {
      const res = await fetch("/api/device-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: deviceId || undefined,
          kind: "winget_list",
          payload: {},
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setWgErr(data.error || "Gagal membaca daftar winget.");
        return;
      }
      const apps = Array.isArray(data.upgrades) ? (data.upgrades as WingetUpgradeItem[]) : [];
      setWgApps(apps);
      setWgMsg(
        apps.length > 0
          ? `Ditemukan ${apps.length} aplikasi yang punya pembaruan.`
          : "Semua aplikasi yang terdeteksi winget sudah versi terbaru."
      );
    } catch {
      setWgErr("Gagal memeriksa aplikasi via winget.");
    } finally {
      setWgLoading(false);
    }
  }

  async function runWingetAction(action: "upgrade" | "install", packageId: string) {
    if (!packageId.trim()) return;
    setWgBusyId(packageId);
    setWgErr("");
    setWgMsg("");
    try {
      const res = await fetch("/api/device-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: deviceId || undefined,
          kind: "winget_action",
          payload: { action, package_id: packageId.trim() },
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setWgErr(data.error || "Aksi winget gagal.");
        return;
      }
      setWgMsg(data.message || `${action} ${packageId} selesai.`);
      if (action === "install") setWgPkgId("");
    } catch {
      setWgErr("Gagal menjalankan aksi winget.");
    } finally {
      setWgBusyId("");
    }
  }

  async function addRule(e: React.FormEvent) {
    e.preventDefault();
    if (!deviceId || !ruleName.trim()) return;
    setRuleMsg("");
    let action_payload: Record<string, unknown> = {};
    if (ruleAction === "notify_popup") {
      action_payload = {
        title: "Aturan Otomatis Gatot",
        message: ruleActionDetail.trim() || ruleName.trim(),
      };
    } else if (ruleAction === "power_action") {
      action_payload = { action: ruleActionDetail.trim() || "sleep" };
    }
    const res = await fetch("/api/rules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId,
        name: ruleName.trim(),
        condition_type: ruleCond,
        threshold: ruleThreshold,
        action_kind: ruleAction,
        action_payload,
      }),
    });
    if (res.status === 401) {
      onUnauthorized();
      return;
    }
    const data = await res.json();
    if (!res.ok) {
      setRuleMsg(data.error || "Gagal menyimpan aturan.");
      return;
    }
    setRuleName("");
    setRuleActionDetail("");
    setRuleMsg("Aturan otomatis berhasil disimpan.");
    loadRulesAndQueue();
  }

  async function removeRule(id: string) {
    await fetch(`/api/rules?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    loadRulesAndQueue();
  }

  async function addOfflineQueue(e: React.FormEvent) {
    e.preventDefault();
    if (!deviceId) return;
    setQMsg("");
    let payload: Record<string, unknown> = {};
    if (qKind === "command") {
      if (!qText.trim()) return;
      payload = { text: qText.trim() };
    } else if (qKind === "power_action") {
      payload = { action: qText.trim() || "lock" };
    } else if (qKind === "notify_popup") {
      payload = { title: "Pesan Antrean Gatot", message: qText.trim() || "Halo dari Gatot Remote" };
    }
    const res = await fetch("/api/queue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId, kind: qKind, payload }),
    });
    if (res.status === 401) {
      onUnauthorized();
      return;
    }
    const data = await res.json();
    if (!res.ok) {
      setQMsg(data.error || "Gagal menitipkan perintah.");
      return;
    }
    setQText("");
    setQMsg(data.message || "Perintah masuk antrean offline.");
    loadRulesAndQueue();
  }

  async function removeQueueItem(id: string) {
    await fetch(`/api/queue?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    loadRulesAndQueue();
  }

  async function runCrossTransfer(e: React.FormEvent) {
    e.preventDefault();
    setXferBusy(true);
    setXferMsg("");
    setXferErr("");
    try {
      const res = await fetch("/api/cross-transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceDeviceId: srcDevId,
          targetDeviceId: dstDevId,
          mode: xferMode,
          root: xferRoot,
          subpath: xferSubpath.trim(),
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setXferErr(data.error || "Transfer lintas laptop gagal.");
        return;
      }
      setXferMsg(data.message || "Transfer selesai.");
    } catch {
      setXferErr("Koneksi terputus saat transfer.");
    } finally {
      setXferBusy(false);
    }
  }

  async function activateLostMode() {
    if (
      !window.confirm(
        "AKTIFKAN LOST MODE (ANTI-MALING)? Laptop akan dikunci, alarm dibunyikan, foto kamera & lokasi langsung dikirim ke Telegram."
      )
    ) {
      return;
    }
    setLostBusy(true);
    setLostErr("");
    setLostResult(null);
    try {
      const res = await fetch("/api/device-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: deviceId || undefined,
          kind: "lost_mode",
          payload: { play_alarm: true },
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setLostErr(data.error || "Lost Mode gagal dijalankan.");
        return;
      }
      setLostResult(data);
    } catch {
      setLostErr("Koneksi terputus saat mengaktifkan Lost Mode.");
    } finally {
      setLostBusy(false);
    }
  }

  return (
    <>
      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Anti-Maling &amp; Lost Mode</h2>
          <span className="brand-sub mono">Darurat</span>
        </div>
        <p className="brand-sub">
          Jika laptop hilang atau tertinggal: kunci layar seketika, bunyikan alarm, jepret foto kamera diam-diam, ambil lokasi Wi-Fi, dan kirim buktinya ke Telegram.
        </p>
        <div className="screen-actions">
          <button
            type="button"
            className="btn-danger"
            disabled={!pcOnline || lostBusy || isViewer}
            onClick={activateLostMode}
          >
            {lostBusy ? "Mengamankan Laptop..." : "Aktifkan Lost Mode Sekarang"}
          </button>
        </div>
        {lostErr && (
          <div className="error-banner" role="alert">
            {lostErr}
          </div>
        )}
        {lostResult && (
          <div className="list-stack">
            <div className="info-banner" role="status">
              {lostResult.message || "Lost Mode berhasil dieksekusi."}
            </div>
            {lostResult.location?.maps_url && (
              <a
                href={lostResult.location.maps_url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary"
              >
                Buka Lokasi di Google Maps ({lostResult.location.city || "Peta"})
              </a>
            )}
            {lostResult.photo?.image_base64 && (
              <div className="screen-frame has-image">
                <img
                  src={`data:${lostResult.photo.mime};base64,${lostResult.photo.image_base64}`}
                  alt="Bukti foto kamera Lost Mode"
                  width={lostResult.photo.width}
                  height={lostResult.photo.height}
                />
              </div>
            )}
          </div>
        )}
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Riwayat Clipboard Laptop</h2>
          <span className="brand-sub mono">{clipboardHistory.length} item</span>
        </div>
        {clipMsg && (
          <div className="info-banner" role="status">
            {clipMsg}
          </div>
        )}
        {clipboardHistory.length === 0 ? (
          <div className="brand-sub">
            Belum ada riwayat clipboard. Copy teks apa pun di laptop (GatotAgent v5.0.0) agar muncul di sini.
          </div>
        ) : (
          <div className="list-stack">
            {clipboardHistory.slice(0, 8).map((item, idx) => (
              <div key={`${item.ts}-${idx}`} className="list-item">
                <div className="list-main">
                  <span className="list-title">{item.text.slice(0, 110)}</span>
                  <span className="list-sub mono">{item.ts.slice(11, 19)} UTC</span>
                </div>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    navigator.clipboard.writeText(item.text).then(() => {
                      setClipMsg("Teks disalin ke perangkat ini.");
                      setTimeout(() => setClipMsg(""), 2000);
                    });
                  }}
                >
                  Salin
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Autonomous Computer-Use Agent</h2>
          <span className="brand-sub mono">Vision Loop</span>
        </div>
        <p className="brand-sub">
          Beri tujuan tugas. AI akan melihat layar laptop, lalu mengklik atau mengetik bertahap secara aman (aksi destruktif otomatis diblokir).
        </p>
        <form className="list-stack" onSubmit={runComputerUse}>
          <label htmlFor="cu-goal" hidden>
            Tujuan tugas Computer-Use Agent
          </label>
          <input
            id="cu-goal"
            type="text"
            className="composer-input"
            placeholder="Contoh: Buka tab baru di Chrome dan cari harga emas hari ini"
            value={cuGoal}
            onChange={(e) => setCuGoal(e.target.value)}
            disabled={!pcOnline || cuBusy || isViewer}
          />
          <div className="inline-row">
            <label htmlFor="cu-steps" className="field-label">
              Maks Langkah
            </label>
            <select
              id="cu-steps"
              className="device-select"
              value={cuMaxSteps}
              onChange={(e) => setCuMaxSteps(Number(e.target.value))}
              disabled={cuBusy || isViewer}
            >
              <option value={2}>2 langkah</option>
              <option value={3}>3 langkah</option>
              <option value={4}>4 langkah</option>
            </select>
            <button
              type="submit"
              className="btn-primary"
              disabled={!pcOnline || cuBusy || !cuGoal.trim() || isViewer}
            >
              {cuBusy ? "AI Bekerja..." : "Jalankan Agen"}
            </button>
          </div>
        </form>
        {cuStatus && (
          <div className="info-banner" role="status">
            {cuStatus}
          </div>
        )}
        {cuErr && (
          <div className="error-banner" role="alert">
            {cuErr}
          </div>
        )}
        {cuSteps.length > 0 && (
          <div className="log-list">
            {cuSteps.map((s, i) => (
              <div key={i} className="log-row mono">
                {s}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Private Second Brain (Tanya Dokumen)</h2>
          <span className="brand-sub mono">RAG Lokal</span>
        </div>
        <p className="brand-sub">
          Cari dan tanyakan isi file PDF, DOCX, TXT, MD, atau CSV di folder Documents &amp; Desktop laptop tanpa upload manual.
        </p>
        <form className="inline-row" onSubmit={askSecondBrain}>
          <label htmlFor="rag-input" hidden>
            Pertanyaan untuk dokumen laptop
          </label>
          <input
            id="rag-input"
            type="text"
            className="composer-input"
            placeholder="Contoh: Berapa total anggaran di proposal Q3?"
            value={ragQuery}
            onChange={(e) => setRagQuery(e.target.value)}
            disabled={!pcOnline || ragBusy}
          />
          <button
            type="submit"
            className="btn-primary"
            disabled={!pcOnline || ragBusy || !ragQuery.trim()}
          >
            {ragBusy ? "Memindai..." : "Tanya Dokumen"}
          </button>
        </form>
        {ragErr && (
          <div className="error-banner" role="alert">
            {ragErr}
          </div>
        )}
        {ragReply && (
          <div className="log-row">
            <div>{ragReply}</div>
            {ragSources.length > 0 && (
              <div className="brand-sub mono" style={{ marginTop: 6 }}>
                Sumber: {ragSources.join(", ")}
              </div>
            )}
          </div>
        )}
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">AI Daily Briefing</h2>
        </div>
        <p className="brand-sub">
          Ringkasan kesehatan seluruh fleet laptop (CPU, RAM, baterai, aktivitas utama) dengan rekomendasi AI.
        </p>
        <div className="screen-actions">
          <button
            type="button"
            className="btn-primary"
            disabled={briefBusy}
            onClick={() => runBriefing(false)}
          >
            {briefBusy ? "Menyusun..." : "Buat Briefing Sekarang"}
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={briefBusy || isViewer}
            onClick={() => runBriefing(true)}
          >
            Buat &amp; Kirim ke Telegram
          </button>
        </div>
        {briefNotice && (
          <div className="info-banner" role="status">
            {briefNotice}
          </div>
        )}
        {briefErr && (
          <div className="error-banner" role="alert">
            {briefErr}
          </div>
        )}
        {briefText && <div className="log-row">{briefText}</div>}
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">AI Process &amp; Idle Watchdog</h2>
        </div>
        <p className="brand-sub">
          Pantau proses render/build atau CPU idle di latar belakang, lalu kirim notifikasi Telegram otomatis begitu selesai.
        </p>
        <form className="list-stack" onSubmit={startWatchdog}>
          <div className="inline-row">
            <label htmlFor="wd-mode" hidden>
              Mode Watchdog
            </label>
            <select
              id="wd-mode"
              className="device-select"
              value={wdMode}
              onChange={(e) => setWdMode(e.target.value as "process_exit" | "cpu_idle")}
              disabled={!pcOnline || wdBusy || isViewer}
            >
              <option value="process_exit">Kabari saat proses selesai</option>
              <option value="cpu_idle">Kabari saat CPU turun idle (&lt;15%)</option>
            </select>
            <label htmlFor="wd-min" hidden>
              Durasi pantau menit
            </label>
            <select
              id="wd-min"
              className="device-select"
              value={wdMinutes}
              onChange={(e) => setWdMinutes(Number(e.target.value))}
              disabled={!pcOnline || wdBusy || isViewer}
            >
              <option value={15}>Maks 15 mnt</option>
              <option value={30}>Maks 30 mnt</option>
              <option value={60}>Maks 60 mnt</option>
            </select>
          </div>
          {wdMode === "process_exit" && (
            <input
              type="text"
              className="composer-input"
              placeholder="Nama proses (contoh: ffmpeg.exe atau blender.exe)"
              value={wdProcess}
              onChange={(e) => setWdProcess(e.target.value)}
              disabled={!pcOnline || wdBusy || isViewer}
            />
          )}
          <button
            type="submit"
            className="btn-secondary"
            disabled={
              !pcOnline ||
              wdBusy ||
              isViewer ||
              (wdMode === "process_exit" && !wdProcess.trim())
            }
          >
            {wdBusy ? "Mengaktifkan..." : "Aktifkan Watchdog"}
          </button>
        </form>
        {wdMsg && (
          <div className="info-banner" role="status">
            {wdMsg}
          </div>
        )}
        {wdErr && (
          <div className="error-banner" role="alert">
            {wdErr}
          </div>
        )}
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Remote Software Manager (winget)</h2>
          <button
            type="button"
            className="btn-secondary"
            disabled={!pcOnline || wgLoading || isViewer}
            onClick={loadWingetUpgrades}
          >
            {wgLoading ? "Memeriksa..." : "Cek Update App"}
          </button>
        </div>
        <form
          className="inline-row"
          onSubmit={(e) => {
            e.preventDefault();
            runWingetAction("install", wgPkgId);
          }}
        >
          <label htmlFor="wg-pkg" hidden>
            ID Paket winget untuk diinstall
          </label>
          <input
            id="wg-pkg"
            type="text"
            className="composer-input"
            placeholder="Install app via winget ID (contoh: 7zip.7zip)"
            value={wgPkgId}
            onChange={(e) => setWgPkgId(e.target.value)}
            disabled={!pcOnline || Boolean(wgBusyId) || isViewer}
          />
          <button
            type="submit"
            className="btn-secondary"
            disabled={!pcOnline || Boolean(wgBusyId) || !wgPkgId.trim() || isViewer}
          >
            {wgBusyId === wgPkgId ? "Menginstall..." : "Install"}
          </button>
        </form>
        {wgMsg && (
          <div className="info-banner" role="status">
            {wgMsg}
          </div>
        )}
        {wgErr && (
          <div className="error-banner" role="alert">
            {wgErr}
          </div>
        )}
        {wgApps.length > 0 && (
          <div className="list-stack">
            {wgApps.map((app) => (
              <div key={app.id} className="list-item">
                <div className="list-main">
                  <span className="list-title">{app.name}</span>
                  <span className="list-sub mono">
                    {app.id} | {app.version} -&gt; {app.available}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={!pcOnline || Boolean(wgBusyId) || isViewer}
                  onClick={() => runWingetAction("upgrade", app.id)}
                >
                  {wgBusyId === app.id ? "Memperbarui..." : "Update"}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Smart Automation Rules (IFTTT)</h2>
          <span className="brand-sub mono">{rules.length} aturan</span>
        </div>
        <form className="list-stack" onSubmit={addRule}>
          <input
            type="text"
            className="composer-input"
            placeholder="Nama aturan (contoh: Sleep saat baterai kritis)"
            value={ruleName}
            onChange={(e) => setRuleName(e.target.value)}
            disabled={isViewer}
          />
          <div className="inline-row">
            <select
              className="device-select"
              value={ruleCond}
              onChange={(e) =>
                setRuleCond(e.target.value as "battery_below" | "ram_above" | "cpu_above")
              }
              disabled={isViewer}
            >
              <option value="battery_below">Jika Baterai &lt;= (%)</option>
              <option value="ram_above">Jika RAM &gt;= (%)</option>
              <option value="cpu_above">Jika CPU &gt;= (%)</option>
            </select>
            <input
              type="number"
              min={5}
              max={99}
              className="device-select"
              value={ruleThreshold}
              onChange={(e) => setRuleThreshold(Number(e.target.value))}
              disabled={isViewer}
            />
          </div>
          <div className="inline-row">
            <select
              className="device-select"
              value={ruleAction}
              onChange={(e) =>
                setRuleAction(e.target.value as "notify_popup" | "cleanup" | "power_action")
              }
              disabled={isViewer}
            >
              <option value="notify_popup">Kirim Popup Pengingat</option>
              <option value="cleanup">Bersihkan Temp &amp; Recycle Bin</option>
              <option value="power_action">Aksi Daya (sleep/lock/mute)</option>
            </select>
            {ruleAction !== "cleanup" && (
              <input
                type="text"
                className="composer-input"
                placeholder={
                  ruleAction === "power_action" ? "sleep / lock / mute" : "Isi pesan popup..."
                }
                value={ruleActionDetail}
                onChange={(e) => setRuleActionDetail(e.target.value)}
                disabled={isViewer}
              />
            )}
            <button type="submit" className="btn-primary" disabled={!deviceId || !ruleName.trim() || isViewer}>
              Tambah Aturan
            </button>
          </div>
        </form>
        {ruleMsg && (
          <div className="info-banner" role="status">
            {ruleMsg}
          </div>
        )}
        {rules.length > 0 && (
          <div className="list-stack">
            {rules.map((r) => (
              <div key={r.id} className="list-item">
                <div className="list-main">
                  <span className="list-title">{r.name}</span>
                  <span className="list-sub mono">
                    {r.condition_type} ({r.threshold}%) -&gt; {r.action_kind}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn-danger"
                  disabled={isViewer}
                  onClick={() => removeRule(r.id)}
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
          <h2 className="side-title">Offline Command Queue</h2>
          <span className="brand-sub mono">{queueItems.length} antrean</span>
        </div>
        <p className="brand-sub">
          Titip perintah saat laptop mati atau offline. Otomatis dieksekusi begitu GatotAgent kembali online.
        </p>
        <form className="inline-row" onSubmit={addOfflineQueue}>
          <select
            className="device-select"
            value={qKind}
            onChange={(e) =>
              setQKind(e.target.value as "command" | "power_action" | "notify_popup" | "cleanup")
            }
            disabled={isViewer}
          >
            <option value="command">Perintah AI</option>
            <option value="notify_popup">Popup Pesan</option>
            <option value="power_action">Aksi Daya</option>
            <option value="cleanup">Cleanup Temp</option>
          </select>
          {qKind !== "cleanup" && (
            <input
              type="text"
              className="composer-input"
              placeholder={qKind === "power_action" ? "lock / sleep / mute" : "Tulis perintah..."}
              value={qText}
              onChange={(e) => setQText(e.target.value)}
              disabled={isViewer}
            />
          )}
          <button type="submit" className="btn-secondary" disabled={!deviceId || isViewer}>
            Titip Antrean
          </button>
        </form>
        {qMsg && (
          <div className="info-banner" role="status">
            {qMsg}
          </div>
        )}
        {queueItems.length > 0 && (
          <div className="list-stack">
            {queueItems.map((q) => (
              <div key={q.id} className="list-item">
                <div className="list-main">
                  <span className="list-title mono">{q.kind}</span>
                  <span className="list-sub mono">{JSON.stringify(q.payload)}</span>
                </div>
                <button
                  type="button"
                  className="btn-danger"
                  disabled={isViewer}
                  onClick={() => removeQueueItem(q.id)}
                >
                  Batal
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="side-card">
        <div className="side-header">
          <h2 className="side-title">Transfer Lintas Laptop</h2>
        </div>
        <p className="brand-sub">
          Salin clipboard atau kirim file langsung dari Laptop A ke Laptop B yang sama-sama online.
        </p>
        <form className="list-stack" onSubmit={runCrossTransfer}>
          <div className="inline-row">
            <select
              className="device-select"
              value={srcDevId}
              onChange={(e) => setSrcDevId(e.target.value)}
              disabled={devices.length < 2 || xferBusy || isViewer}
            >
              <option value="">Laptop Sumber</option>
              {devices.map((d) => (
                <option key={`src-${d.id}`} value={d.id}>
                  Dari: {d.name} ({d.online ? "Online" : "Offline"})
                </option>
              ))}
            </select>
            <select
              className="device-select"
              value={dstDevId}
              onChange={(e) => setDstDevId(e.target.value)}
              disabled={devices.length < 2 || xferBusy || isViewer}
            >
              <option value="">Laptop Tujuan</option>
              {devices.map((d) => (
                <option key={`dst-${d.id}`} value={d.id}>
                  Ke: {d.name} ({d.online ? "Online" : "Offline"})
                </option>
              ))}
            </select>
          </div>
          <div className="inline-row">
            <select
              className="device-select"
              value={xferMode}
              onChange={(e) => setXferMode(e.target.value as "clipboard" | "file")}
              disabled={xferBusy || isViewer}
            >
              <option value="clipboard">Sinkron Clipboard</option>
              <option value="file">Kirim File ke Downloads/GatotDrop</option>
            </select>
            {xferMode === "file" && (
              <>
                <select
                  className="device-select"
                  value={xferRoot}
                  onChange={(e) =>
                    setXferRoot(e.target.value as "desktop" | "documents" | "downloads")
                  }
                  disabled={xferBusy || isViewer}
                >
                  <option value="desktop">Desktop</option>
                  <option value="documents">Documents</option>
                  <option value="downloads">Downloads</option>
                </select>
                <input
                  type="text"
                  className="composer-input"
                  placeholder="Nama file (contoh: laporan.pdf)"
                  value={xferSubpath}
                  onChange={(e) => setXferSubpath(e.target.value)}
                  disabled={xferBusy || isViewer}
                />
              </>
            )}
            <button
              type="submit"
              className="btn-primary"
              disabled={devices.length < 2 || !srcDevId || !dstDevId || srcDevId === dstDevId || xferBusy || isViewer}
            >
              {xferBusy ? "Mengirim..." : "Transfer Sekarang"}
            </button>
          </div>
        </form>
        {xferMsg && (
          <div className="info-banner" role="status">
            {xferMsg}
          </div>
        )}
        {xferErr && (
          <div className="error-banner" role="alert">
            {xferErr}
          </div>
        )}
      </section>
    </>
  );
}
