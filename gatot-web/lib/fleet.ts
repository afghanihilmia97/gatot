import crypto from "node:crypto";
import type { BridgeLogEntry, BridgeMetrics } from "./bridge";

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

export interface FleetDevice {
  id: string;
  device_key: string;
  name: string;
  display_name: string | null;
  revoked: boolean;
  os: string;
  agent_version?: string;
  gatot_ui_open: boolean;
  model: string;
  metrics: BridgeMetrics | null;
  battery: BatteryInfo | null;
  processes: ProcessItem[];
  activity: ActivityItem[];
  logs: BridgeLogEntry[];
  last_seen_at: string;
  online: boolean;
}

export interface AuditLogEntry {
  id: string;
  device_id: string | null;
  device_name: string;
  action: string;
  detail: string;
  created_at: string;
}

export interface AlertSettings {
  telegram_bot_token: string;
  telegram_chat_id: string;
  webhook_url: string;
  ram_threshold: number;
  alert_on_online: boolean;
  last_alert_at: string | null;
}

export type FleetCommandKind =
  | "command"
  | "screen"
  | "screen_record"
  | "camera"
  | "location"
  | "wake"
  | "kill_process"
  | "remote_click"
  | "power_action"
  | "notify_popup"
  | "fs_list"
  | "fs_download"
  | "fs_upload"
  | "clipboard_get"
  | "clipboard_set";

export interface ScheduleItem {
  id: string;
  device_id: string;
  label: string;
  time_hhmm: string;
  kind: "command" | "power_action" | "notify_popup" | "wake";
  payload: Record<string, unknown>;
  enabled: boolean;
  last_run_date: string;
  created_at: string;
}

const ONLINE_THRESHOLD_MS = 30_000;
const ALERT_COOLDOWN_MS = 10 * 60_000;

function getSupabaseConfig() {
  const url = (
    process.env.SUPABASE_URL ??
    process.env.NEXT_PUBLIC_SUPABASE_URL ??
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  return { url, serviceKey, configured: Boolean(url && serviceKey) };
}

export function isFleetConfigured(): boolean {
  return getSupabaseConfig().configured;
}

export function verifyAgentAuth(req: Request): boolean {
  const expected = (
    process.env.GATOT_FLEET_SECRET ??
    process.env.GATOT_BRIDGE_SECRET ??
    ""
  ).trim();
  if (!expected) return false;
  const header = req.headers.get("authorization") ?? "";
  if (!header.startsWith("Bearer ")) return false;
  const token = header.slice(7).trim();
  const a = Buffer.from(token, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function sbFetch(
  path: string,
  options: {
    method?: "GET" | "POST" | "PATCH" | "DELETE";
    body?: unknown;
    prefer?: string;
  } = {}
) {
  const { url, serviceKey, configured } = getSupabaseConfig();
  if (!configured) {
    throw new Error("SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY belum diatur.");
  }

  const headers: Record<string, string> = {
    apikey: serviceKey,
    "Content-Type": "application/json",
  };
  if (!serviceKey.startsWith("sb_secret_")) {
    headers["Authorization"] = `Bearer ${serviceKey}`;
  }
  if (options.prefer) {
    headers["Prefer"] = options.prefer;
  }

  const res = await fetch(`${url}/rest/v1/${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    cache: "no-store",
  });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    const msg =
      typeof data === "object" && data && "message" in data
        ? String((data as { message: unknown }).message)
        : `Supabase HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

export async function listFleetDevices(): Promise<FleetDevice[]> {
  const rows = (await sbFetch(
    "gatot_devices?select=*&order=last_seen_at.desc"
  )) as Array<Omit<FleetDevice, "online">>;
  const now = Date.now();
  return (rows ?? []).map((row) => ({
    ...row,
    processes: Array.isArray(row.processes) ? row.processes : [],
    activity: Array.isArray(row.activity) ? row.activity : [],
    logs: Array.isArray(row.logs) ? row.logs : [],
    online:
      !row.revoked && now - Date.parse(row.last_seen_at) <= ONLINE_THRESHOLD_MS,
  }));
}

export async function recordAuditLog(
  deviceId: string | null,
  deviceName: string,
  action: string,
  detail: string
) {
  try {
    await sbFetch("gatot_audit_logs", {
      method: "POST",
      body: {
        device_id: deviceId,
        device_name: deviceName,
        action,
        detail: detail.slice(0, 300),
      },
    });
  } catch {
    // Non-fatal
  }
}

export async function listAuditLogs(limit = 25): Promise<AuditLogEntry[]> {
  try {
    const rows = (await sbFetch(
      `gatot_audit_logs?select=*&order=created_at.desc&limit=${limit}`
    )) as AuditLogEntry[];
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

export async function getAlertSettings(): Promise<AlertSettings> {
  const rows = (await sbFetch(
    "gatot_alert_settings?id=eq.default&select=*"
  )) as AlertSettings[];
  const row = rows?.[0];
  return (
    row ?? {
      telegram_bot_token: "",
      telegram_chat_id: "",
      webhook_url: "",
      ram_threshold: 90,
      alert_on_online: true,
      last_alert_at: null,
    }
  );
}

export async function saveAlertSettings(patch: Partial<AlertSettings>) {
  await sbFetch("gatot_alert_settings?id=eq.default", {
    method: "PATCH",
    body: {
      ...patch,
      updated_at: new Date().toISOString(),
    },
  });
}

export async function sendExternalAlert(
  settings: AlertSettings,
  text: string
): Promise<boolean> {
  let sent = false;
  if (settings.telegram_bot_token && settings.telegram_chat_id) {
    try {
      const res = await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(
          settings.telegram_bot_token
        )}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: settings.telegram_chat_id,
            text,
          }),
        }
      );
      if (res.ok) sent = true;
    } catch {
      // ignore
    }
  }
  if (settings.webhook_url) {
    try {
      const res = await fetch(settings.webhook_url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: text, text }),
      });
      if (res.ok) sent = true;
    } catch {
      // ignore
    }
  }
  if (sent) {
    await saveAlertSettings({ last_alert_at: new Date().toISOString() }).catch(
      () => {}
    );
  }
  return sent;
}

export async function upsertDeviceAndClaimCommands(payload: {
  device_key: string;
  name: string;
  os: string;
  agent_version?: string;
  gatot_ui_open: boolean;
  model: string;
  metrics: BridgeMetrics;
  battery?: BatteryInfo | null;
  processes?: ProcessItem[];
  activity?: ActivityItem[];
  logs: BridgeLogEntry[];
}) {
  const existingRows = (await sbFetch(
    `gatot_devices?device_key=eq.${encodeURIComponent(
      payload.device_key
    )}&select=id,revoked,display_name,last_seen_at`
  )) as Array<{
    id: string;
    revoked: boolean;
    display_name: string | null;
    last_seen_at: string;
  }>;
  const existing = existingRows?.[0];
  if (existing?.revoked) {
    return { device_id: existing.id, revoked: true, pending_commands: [] };
  }

  const wasLongOffline =
    !existing ||
    Date.now() - Date.parse(existing.last_seen_at) > 5 * 60_000;

  const nowIso = new Date().toISOString();
  const upserted = (await sbFetch("gatot_devices?on_conflict=device_key", {
    method: "POST",
    prefer: "resolution=merge-duplicates,return=representation",
    body: {
      device_key: payload.device_key,
      name: payload.name,
      os: payload.os,
      agent_version: payload.agent_version || "2.0.0",
      gatot_ui_open: payload.gatot_ui_open,
      model: payload.model,
      metrics: payload.metrics,
      battery: payload.battery ?? {},
      processes: payload.processes ?? [],
      activity: payload.activity ?? [],
      logs: payload.logs,
      last_seen_at: nowIso,
    },
  })) as Array<{ id: string }>;

  const deviceId = upserted?.[0]?.id;
  if (!deviceId) {
    throw new Error("Gagal mendaftarkan device.");
  }

  // Trigger optional Telegram/Webhook alert (rate-limited)
  try {
    const settings = await getAlertSettings();
    const hasChannel = Boolean(
      (settings.telegram_bot_token && settings.telegram_chat_id) ||
        settings.webhook_url
    );
    const cooldownReady =
      !settings.last_alert_at ||
      Date.now() - Date.parse(settings.last_alert_at) >= ALERT_COOLDOWN_MS;
    if (hasChannel && cooldownReady) {
      const label = existing?.display_name || payload.name;
      if (wasLongOffline && settings.alert_on_online) {
        await sendExternalAlert(
          settings,
          `[Gatot Fleet] Laptop ${label} baru saja ONLINE.`
        );
      } else if (
        payload.metrics &&
        payload.metrics.mem >= (settings.ram_threshold || 90)
      ) {
        await sendExternalAlert(
          settings,
          `[Gatot Fleet] Peringatan RAM tinggi di ${label}: RAM ${payload.metrics.mem}% (CPU ${payload.metrics.cpu}%).`
        );
      }
    }
  } catch {
    // Non-fatal
  }

  // Check daily due schedules (WIB / UTC+7) for this device
  try {
    const wibNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
    const todayStr = wibNow.toISOString().slice(0, 10);
    const hhmm = wibNow.toISOString().slice(11, 16);
    const dueRows = (await sbFetch(
      `gatot_schedules?device_id=eq.${encodeURIComponent(
        deviceId
      )}&enabled=eq.true&time_hhmm=eq.${encodeURIComponent(
        hhmm
      )}&last_run_date=neq.${encodeURIComponent(todayStr)}&select=*`
    )) as ScheduleItem[];
    for (const sched of dueRows ?? []) {
      await sbFetch(`gatot_schedules?id=eq.${encodeURIComponent(sched.id)}`, {
        method: "PATCH",
        body: { last_run_date: todayStr },
      });
      await sbFetch("gatot_commands", {
        method: "POST",
        body: {
          device_id: deviceId,
          kind: sched.kind,
          payload: sched.payload ?? {},
          status: "pending",
        },
      });
      await recordAuditLog(
        deviceId,
        existing?.display_name || payload.name,
        `schedule:${sched.kind}`,
        `${sched.label} (${sched.time_hhmm} WIB)`
      );
    }
  } catch {
    // Non-fatal
  }

  const pending = (await sbFetch(
    `gatot_commands?device_id=eq.${encodeURIComponent(
      deviceId
    )}&status=eq.pending&order=created_at.asc&limit=5`
  )) as Array<{ id: string; kind: string; payload: Record<string, unknown> }>;

  for (const job of pending ?? []) {
    await sbFetch(`gatot_commands?id=eq.${encodeURIComponent(job.id)}`, {
      method: "PATCH",
      body: { status: "running", updated_at: new Date().toISOString() },
    });
  }

  return { device_id: deviceId, revoked: false, pending_commands: pending ?? [] };
}

export async function completeFleetCommand(
  commandId: string,
  status: "done" | "error",
  result: unknown,
  error?: string
) {
  await sbFetch(`gatot_commands?id=eq.${encodeURIComponent(commandId)}`, {
    method: "PATCH",
    body: {
      status,
      result: result ?? null,
      error: error ?? null,
      updated_at: new Date().toISOString(),
    },
  });
}

export async function updateDeviceMeta(
  deviceId: string,
  patch: { display_name?: string | null; revoked?: boolean }
) {
  await sbFetch(`gatot_devices?id=eq.${encodeURIComponent(deviceId)}`, {
    method: "PATCH",
    body: patch,
  });
}

export async function dispatchFleetCommand(
  deviceId: string,
  kind: FleetCommandKind,
  payload: Record<string, unknown> = {},
  timeoutMs = 28_000,
  auditLabel?: string
): Promise<Record<string, unknown>> {
  const created = (await sbFetch("gatot_commands", {
    method: "POST",
    prefer: "return=representation",
    body: {
      device_id: deviceId,
      kind,
      payload,
      status: "pending",
    },
  })) as Array<{ id: string }>;

  const commandId = created?.[0]?.id;
  if (!commandId) {
    throw new Error("Gagal membuat antrean perintah.");
  }

  recordAuditLog(
    deviceId,
    auditLabel || deviceId.slice(0, 8),
    kind,
    typeof payload?.text === "string"
      ? payload.text
      : JSON.stringify(payload).slice(0, 180)
  );

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 450));
    const rows = (await sbFetch(
      `gatot_commands?id=eq.${encodeURIComponent(commandId)}&select=status,result,error`
    )) as Array<{
      status: string;
      result: Record<string, unknown> | null;
      error: string | null;
    }>;
    const row = rows?.[0];
    if (!row) continue;
    if (row.status === "done") {
      return row.result ?? { ok: true };
    }
    if (row.status === "error") {
      throw new Error(row.error || "Perintah gagal dijalankan di laptop.");
    }
  }

  throw new Error("Laptop tidak merespons tepat waktu (timeout).");
}

export async function listSchedules(deviceId?: string): Promise<ScheduleItem[]> {
  const filter = deviceId
    ? `device_id=eq.${encodeURIComponent(deviceId)}&`
    : "";
  const rows = (await sbFetch(
    `gatot_schedules?${filter}select=*&order=time_hhmm.asc`
  )) as ScheduleItem[];
  return Array.isArray(rows) ? rows : [];
}

export async function createSchedule(input: {
  device_id: string;
  label: string;
  time_hhmm: string;
  kind: "command" | "power_action" | "notify_popup" | "wake";
  payload: Record<string, unknown>;
}) {
  const rows = (await sbFetch("gatot_schedules", {
    method: "POST",
    prefer: "return=representation",
    body: {
      device_id: input.device_id,
      label: input.label.slice(0, 80),
      time_hhmm: input.time_hhmm,
      kind: input.kind,
      payload: input.payload,
      enabled: true,
    },
  })) as ScheduleItem[];
  return rows?.[0];
}

export async function deleteSchedule(scheduleId: string) {
  await sbFetch(`gatot_schedules?id=eq.${encodeURIComponent(scheduleId)}`, {
    method: "DELETE",
  });
}
