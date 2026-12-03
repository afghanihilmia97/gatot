import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { fetchBridge, getBridgeConfig } from "@/lib/bridge";
import { isFleetConfigured, listAuditLogs, listFleetDevices } from "@/lib/fleet";

export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const cfg = getBridgeConfig();
  const checkedAt = new Date().toISOString();
  const { searchParams } = new URL(req.url);
  const requestedDeviceId = searchParams.get("deviceId")?.trim() || "";

  if (isFleetConfigured()) {
    try {
      const [devices, auditLogs] = await Promise.all([
        listFleetDevices(ctx.userId),
        listAuditLogs(20, ctx.userId),
      ]);
      const selected =
        devices.find((d) => d.id === requestedDeviceId) ||
        devices.find((d) => d.online) ||
        devices[0] ||
        null;

      return NextResponse.json({
        ok: true,
        fleetMode: true,
        devices: devices.map((d) => ({
          id: d.id,
          name: d.display_name || d.name,
          rawName: d.name,
          displayName: d.display_name || "",
          revoked: d.revoked,
          paused: Boolean(d.paused),
          os: d.os,
          agentVersion: d.agent_version || "2.0.0",
          online: d.online,
          gatotUiOpen: d.gatot_ui_open,
          metrics: d.online ? d.metrics : null,
          battery: d.online ? d.battery : null,
          systemInfo: d.system_info || null,
          lastSeenAt: d.last_seen_at,
        })),
        selectedDeviceId: selected?.id ?? null,
        online: Boolean(selected?.online),
        bridgeConfigured: true,
        geminiFallbackReady: cfg.geminiFallbackReady,
        model: selected?.model || cfg.geminiModel,
        pcName: selected ? selected.display_name || selected.name : null,
        os: selected?.os || null,
        gatotUiOpen: Boolean(selected?.gatot_ui_open),
        paused: Boolean(selected?.paused),
        metrics: selected?.online ? selected.metrics : null,
        battery: selected?.online ? selected.battery : null,
        systemInfo: selected?.system_info || null,
        processes: selected?.online ? selected.processes : [],
        activity: selected?.activity ?? [],
        clipboardHistory: Array.isArray(selected?.clipboard_history)
          ? selected.clipboard_history
          : [],
        logs: selected?.logs ?? [],
        auditLogs,
        checkedAt,
        error: !selected
          ? "Belum ada laptop terdaftar. Jalankan GatotAgent.exe di laptop kamu."
          : selected.revoked
          ? `Akses laptop ${selected.display_name || selected.name} sedang dicabut (Revoked).`
          : !selected.online
          ? `Laptop ${selected.display_name || selected.name} sedang offline.`
          : undefined,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal membaca daftar laptop.";
      return NextResponse.json({
        ok: true,
        fleetMode: true,
        devices: [],
        selectedDeviceId: null,
        online: false,
        bridgeConfigured: true,
        geminiFallbackReady: cfg.geminiFallbackReady,
        model: cfg.geminiModel,
        pcName: null,
        os: null,
        metrics: null,
        battery: null,
        processes: [],
        activity: [],
        logs: [],
        auditLogs: [],
        checkedAt,
        error: msg,
      });
    }
  }

  if (!cfg.bridgeConfigured) {
    return NextResponse.json({
      ok: true,
      fleetMode: false,
      devices: [],
      selectedDeviceId: null,
      online: false,
      bridgeConfigured: false,
      geminiFallbackReady: cfg.geminiFallbackReady,
      model: cfg.geminiModel,
      pcName: null,
      os: null,
      metrics: null,
      battery: null,
      processes: [],
      activity: [],
      logs: [],
      auditLogs: [],
      checkedAt,
      error: "Belum ada koneksi laptop yang dikonfigurasi di Vercel.",
    });
  }

  try {
    const [health, logsRes] = await Promise.all([
      fetchBridge("/health", { timeoutMs: 4000 }),
      fetchBridge("/logs", { timeoutMs: 4000 }).catch(() => ({ logs: [] })),
    ]);

    return NextResponse.json({
      ok: true,
      fleetMode: false,
      devices: [],
      selectedDeviceId: null,
      online: true,
      bridgeConfigured: true,
      geminiFallbackReady: cfg.geminiFallbackReady,
      model: health.model || cfg.geminiModel,
      pcName: health.pc_name || "Windows PC",
      os: health.os || "Windows",
      gatotUiAttached: Boolean(health.gatot_ui_attached),
      gatotUiOpen: Boolean(health.gatot_ui_open),
      metrics: health.metrics || null,
      battery: null,
      processes: [],
      activity: [],
      logs: Array.isArray(logsRes.logs) ? logsRes.logs : [],
      auditLogs: [],
      checkedAt,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bridge tidak merespons.";
    return NextResponse.json({
      ok: true,
      fleetMode: false,
      devices: [],
      selectedDeviceId: null,
      online: false,
      bridgeConfigured: true,
      geminiFallbackReady: cfg.geminiFallbackReady,
      model: cfg.geminiModel,
      pcName: null,
      os: null,
      metrics: null,
      battery: null,
      processes: [],
      activity: [],
      logs: [],
      auditLogs: [],
      checkedAt,
      error: `PC lokal tidak terjangkau (${message}).`,
    });
  }
}
