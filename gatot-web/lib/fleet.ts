import crypto from "node:crypto";
import type { BridgeLogEntry, BridgeMetrics } from "./bridge";
import { findSaasUserBySecret } from "./saas";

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

export interface FleetDevice {
  id: string;
  device_key: string;
  name: string;
  display_name: string | null;
  revoked: boolean;
  os: string;
  agent_version?: string;
  paused?: boolean;
  gatot_ui_open: boolean;
  model: string;
  metrics: BridgeMetrics | null;
  battery: BatteryInfo | null;
  system_info: SystemInfo | null;
  processes: ProcessItem[];
  activity: ActivityItem[];
  clipboard_history?: Array<{ text: string; ts: string }>;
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
  disk_threshold?: number;
  safe_wifi_ssid?: string;
  alert_on_online: boolean;
  alert_on_battery_full?: boolean;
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
  | "remote_scroll"
  | "remote_drag"
  | "lost_mode"
  | "power_action"
  | "notify_popup"
  | "fs_list"
  | "fs_download"
  | "fs_upload"
  | "fs_search"
  | "fs_backup_zip"
  | "clipboard_get"
  | "clipboard_set"
  | "remote_keys"
  | "run_shell"
  | "media_control"
  | "smart_cleanup"
  | "wol_wake"
  | "open_url"
  | "focus_mode"
  | "self_update"
  | "rag_search"
  | "watchdog"
  | "winget_list"
  | "winget_action";

export interface RuleItem {
  id: string;
  device_id: string;
  name: string;
  condition_type: "battery_low" | "ram_high" | "disk_high";
  threshold: number;
  action_kind: "power_action" | "notify_popup" | "smart_cleanup" | "command";
  action_payload: Record<string, unknown>;
  enabled: boolean;
  last_triggered_at: string | null;
}

export interface QueuedCommandItem {
  id: string;
  device_id: string;
  kind: string;
  payload: Record<string, unknown>;
  status: string;
  created_at: string;
}

export interface MacroItem {
  id: string;
  name: string;
  kind: string;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface ChatRecord {
  id: string;
  device_id: string | null;
  role: "user" | "assistant";
  content: string;
  source: string | null;
  model: string | null;
  tools_used: Array<{ name: string; args: Record<string, unknown>; result: string }>;
  created_at: string;
}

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

export async function resolveAgentTenant(
  req: Request
): Promise<{ ok: boolean; ownerId: string | null; deviceLimit: number; error?: string }> {
  if (verifyAgentAuth(req)) {
    return { ok: true, ownerId: null, deviceLimit: 999 };
  }
  const header = req.headers.get("authorization") ?? "";
  if (!header.startsWith("Bearer ")) {
    return { ok: false, ownerId: null, deviceLimit: 0, error: "Unauthorized" };
  }
  const token = header.slice(7).trim();
  try {
    const user = await findSaasUserBySecret(token);
    if (!user) {
      return { ok: false, ownerId: null, deviceLimit: 0, error: "Invalid agent_secret" };
    }
    if (user.status === "suspended") {
      return { ok: false, ownerId: null, deviceLimit: 0, error: "Account suspended" };
    }
    return {
      ok: true,
      ownerId: user.id,
      deviceLimit: Math.max(1, Number(user.device_limit ?? 2)),
    };
  } catch {
    return { ok: false, ownerId: null, deviceLimit: 0, error: "Auth lookup failed" };
  }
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

export async function listFleetDevices(
  ownerId?: string | null
): Promise<FleetDevice[]> {
  let ownerFilter = "";
  if (typeof ownerId === "string" && ownerId.length > 0) {
    ownerFilter = `&owner_id=eq.${encodeURIComponent(ownerId)}`;
  } else if (ownerId === null) {
    ownerFilter = "&owner_id=is.null";
  }
  const rows = (await sbFetch(
    `gatot_devices?select=*${ownerFilter}&order=last_seen_at.desc`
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
  detail: string,
  ownerId?: string | null
) {
  try {
    await sbFetch("gatot_audit_logs", {
      method: "POST",
      body: {
        device_id: deviceId,
        device_name: deviceName,
        action,
        detail: detail.slice(0, 300),
        ...(ownerId ? { owner_id: ownerId } : {}),
      },
    });
  } catch {
    // Non-fatal
  }
}

export async function listAuditLogs(
  limit = 25,
  ownerId?: string | null
): Promise<AuditLogEntry[]> {
  try {
    let ownerFilter = "";
    if (typeof ownerId === "string" && ownerId.length > 0) {
      ownerFilter = `&owner_id=eq.${encodeURIComponent(ownerId)}`;
    } else if (ownerId === null) {
      ownerFilter = "&owner_id=is.null";
    }
    const rows = (await sbFetch(
      `gatot_audit_logs?select=*${ownerFilter}&order=created_at.desc&limit=${limit}`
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
  paused?: boolean;
  gatot_ui_open: boolean;
  model: string;
  metrics: BridgeMetrics;
  battery?: BatteryInfo | null;
  system_info?: SystemInfo | null;
  watchdog_events?: string[];
  clipboard_history?: Array<{ text: string; ts: string }>;
  processes?: ProcessItem[];
  activity?: ActivityItem[];
  logs: BridgeLogEntry[];
  owner_id?: string | null;
  device_limit?: number;
}) {
  const existingRows = (await sbFetch(
    `gatot_devices?device_key=eq.${encodeURIComponent(
      payload.device_key
    )}&select=id,revoked,display_name,last_seen_at,owner_id`
  )) as Array<{
    id: string;
    revoked: boolean;
    display_name: string | null;
    last_seen_at: string;
    owner_id?: string | null;
  }>;
  const existing = existingRows?.[0];
  if (existing?.revoked) {
    return { device_id: existing.id, revoked: true, pending_commands: [] };
  }

  // Enforce SaaS tenant device quota when registering a brand-new laptop
  if (!existing && payload.owner_id && payload.device_limit) {
    const owned = (await sbFetch(
      `gatot_devices?owner_id=eq.${encodeURIComponent(
        payload.owner_id
      )}&revoked=eq.false&select=id`
    )) as Array<{ id: string }>;
    if ((owned?.length ?? 0) >= payload.device_limit) {
      throw new Error(
        `Kuota laptop paket Anda penuh (${payload.device_limit} laptop). Upgrade paket di portal Gatot SaaS.`
      );
    }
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
      ...(payload.owner_id ? { owner_id: payload.owner_id } : {}),
      name: payload.name,
      os: payload.os,
      agent_version: payload.agent_version || "2.0.0",
      paused: Boolean(payload.paused),
      gatot_ui_open: payload.gatot_ui_open,
      model: payload.model,
      metrics: payload.metrics,
      battery: payload.battery ?? {},
      system_info: payload.system_info ?? {},
      processes: payload.processes ?? [],
      activity: payload.activity ?? [],
      clipboard_history: payload.clipboard_history ?? [],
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
      const safeWifi = (settings.safe_wifi_ssid || "").trim();
      const curWifi = (payload.system_info?.wifi_ssid || "").trim();
      const diskLimit = settings.disk_threshold || 90;
      const lowDisk = (payload.system_info?.disks || []).find(
        (d) => d.used_pct >= diskLimit
      );

      if (wasLongOffline && settings.alert_on_online) {
        await sendExternalAlert(
          settings,
          `[Gatot Fleet] Laptop ${label} baru saja ONLINE (Wi-Fi: ${curWifi || "-"}).`
        );
      } else if (safeWifi && curWifi && curWifi.toLowerCase() !== safeWifi.toLowerCase()) {
        await sendExternalAlert(
          settings,
          `[Gatot Geofence] ${label} tersambung ke Wi-Fi di luar zona aman: "${curWifi}" (zona aman: "${safeWifi}").`
        );
      } else if (
        settings.alert_on_battery_full &&
        payload.battery?.present &&
        payload.battery?.plugged &&
        (payload.battery?.percent ?? 0) >= 95
      ) {
        await sendExternalAlert(
          settings,
          `[Gatot Baterai] Baterai ${label} sudah penuh (${payload.battery.percent}%). Charger boleh dicabut.`
        );
      } else if (lowDisk) {
        await sendExternalAlert(
          settings,
          `[Gatot Disk] Penyimpanan ${label} drive ${lowDisk.mount} hampir penuh (${lowDisk.used_pct}%, sisa ${lowDisk.free_gb} GB).`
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

  // Watchdog completion notifications + Smart Automation Rules (If-This-Then-That)
  try {
    const settings = await getAlertSettings();
    const label = existing?.display_name || payload.name;
    for (const evt of payload.watchdog_events ?? []) {
      await recordAuditLog(deviceId, label, "watchdog_done", evt);
      await sendExternalAlert(settings, `[Gatot Watchdog - ${label}] ${evt}`);
    }

    const rules = (await sbFetch(
      `gatot_rules?device_id=eq.${encodeURIComponent(deviceId)}&enabled=eq.true&select=*`
    )) as RuleItem[];
    const nowMs = Date.now();
    for (const rule of rules ?? []) {
      if (
        rule.last_triggered_at &&
        nowMs - Date.parse(rule.last_triggered_at) < 15 * 60_000
      ) {
        continue;
      }
      let triggered = false;
      if (
        rule.condition_type === "battery_low" &&
        payload.battery?.present &&
        !payload.battery?.plugged &&
        (payload.battery?.percent ?? 100) <= rule.threshold
      ) {
        triggered = true;
      } else if (
        rule.condition_type === "ram_high" &&
        (payload.metrics?.mem ?? 0) >= rule.threshold
      ) {
        triggered = true;
      } else if (
        rule.condition_type === "disk_high" &&
        (payload.system_info?.disks ?? []).some((d) => d.used_pct >= rule.threshold)
      ) {
        triggered = true;
      }
      if (triggered) {
        await sbFetch(`gatot_rules?id=eq.${encodeURIComponent(rule.id)}`, {
          method: "PATCH",
          body: { last_triggered_at: new Date().toISOString() },
        });
        await sbFetch("gatot_commands", {
          method: "POST",
          body: {
            device_id: deviceId,
            kind: rule.action_kind,
            payload: rule.action_payload ?? {},
            status: "pending",
          },
        });
        await recordAuditLog(
          deviceId,
          label,
          `rule:${rule.condition_type}`,
          `${rule.name} -> ${rule.action_kind}`
        );
      }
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

export async function listChatMessages(limit = 40): Promise<ChatRecord[]> {
  try {
    const rows = (await sbFetch(
      `gatot_chat_messages?select=*&order=created_at.desc&limit=${limit}`
    )) as ChatRecord[];
    return Array.isArray(rows) ? [...rows].reverse() : [];
  } catch {
    return [];
  }
}

export async function appendChatMessage(input: {
  device_id?: string | null;
  role: "user" | "assistant";
  content: string;
  source?: string | null;
  model?: string | null;
  tools_used?: unknown[];
}) {
  if (!isFleetConfigured()) return;
  try {
    await sbFetch("gatot_chat_messages", {
      method: "POST",
      body: {
        device_id: input.device_id || null,
        role: input.role,
        content: input.content.slice(0, 8000),
        source: input.source || null,
        model: input.model || null,
        tools_used: Array.isArray(input.tools_used) ? input.tools_used : [],
      },
    });
  } catch {
    // Non-fatal
  }
}

export async function clearChatMessages() {
  await sbFetch("gatot_chat_messages?id=not.is.null", { method: "DELETE" });
}

export async function listMacros(): Promise<MacroItem[]> {
  try {
    const rows = (await sbFetch(
      "gatot_macros?select=*&order=created_at.asc"
    )) as MacroItem[];
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

export async function createMacro(input: {
  name: string;
  kind: string;
  payload: Record<string, unknown>;
}) {
  const rows = (await sbFetch("gatot_macros", {
    method: "POST",
    prefer: "return=representation",
    body: {
      name: input.name.slice(0, 60),
      kind: input.kind,
      payload: input.payload,
    },
  })) as MacroItem[];
  return rows?.[0];
}

export async function deleteMacro(id: string) {
  await sbFetch(`gatot_macros?id=eq.${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function listRules(deviceId?: string): Promise<RuleItem[]> {
  const filter = deviceId ? `device_id=eq.${encodeURIComponent(deviceId)}&` : "";
  const rows = (await sbFetch(
    `gatot_rules?${filter}select=*&order=created_at.desc`
  )) as RuleItem[];
  return Array.isArray(rows) ? rows : [];
}

export async function createRule(input: {
  device_id: string;
  name: string;
  condition_type: "battery_low" | "ram_high" | "disk_high";
  threshold: number;
  action_kind: "power_action" | "notify_popup" | "smart_cleanup" | "command";
  action_payload: Record<string, unknown>;
}) {
  const rows = (await sbFetch("gatot_rules", {
    method: "POST",
    prefer: "return=representation",
    body: {
      device_id: input.device_id,
      name: input.name.slice(0, 80),
      condition_type: input.condition_type,
      threshold: input.threshold,
      action_kind: input.action_kind,
      action_payload: input.action_payload,
      enabled: true,
    },
  })) as RuleItem[];
  return rows?.[0];
}

export async function deleteRule(id: string) {
  await sbFetch(`gatot_rules?id=eq.${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function enqueueOfflineCommand(
  deviceId: string,
  kind: FleetCommandKind,
  payload: Record<string, unknown>,
  auditLabel?: string
) {
  const created = (await sbFetch("gatot_commands", {
    method: "POST",
    prefer: "return=representation",
    body: {
      device_id: deviceId,
      kind,
      payload,
      status: "pending",
    },
  })) as QueuedCommandItem[];
  await recordAuditLog(
    deviceId,
    auditLabel || deviceId.slice(0, 8),
    `queue:${kind}`,
    JSON.stringify(payload).slice(0, 160)
  );
  return created?.[0];
}

export async function listQueuedCommands(deviceId?: string): Promise<QueuedCommandItem[]> {
  const filter = deviceId ? `device_id=eq.${encodeURIComponent(deviceId)}&` : "";
  const rows = (await sbFetch(
    `gatot_commands?${filter}status=eq.pending&select=id,device_id,kind,payload,status,created_at&order=created_at.desc&limit=20`
  )) as QueuedCommandItem[];
  return Array.isArray(rows) ? rows : [];
}

export async function deleteQueuedCommand(id: string) {
  await sbFetch(`gatot_commands?id=eq.${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
