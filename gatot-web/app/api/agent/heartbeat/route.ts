import { NextResponse } from "next/server";
import {
  isFleetConfigured,
  resolveAgentTenant,
  upsertDeviceAndClaimCommands,
} from "@/lib/fleet";

export async function POST(req: Request) {
  const tenant = await resolveAgentTenant(req);
  if (!tenant.ok) {
    return NextResponse.json(
      { ok: false, error: tenant.error || "Unauthorized" },
      { status: 401 }
    );
  }
  if (!isFleetConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Supabase belum dikonfigurasi di Vercel." },
      { status: 503 }
    );
  }

  try {
    const body = await req.json();
    const deviceKey = String(body?.device_key ?? "").trim();
    if (!deviceKey) {
      return NextResponse.json(
        { ok: false, error: "device_key wajib diisi." },
        { status: 400 }
      );
    }

    const res = await upsertDeviceAndClaimCommands({
      device_key: deviceKey,
      owner_id: tenant.ownerId,
      device_limit: tenant.deviceLimit,
      name: String(body?.name ?? deviceKey).trim(),
      os: String(body?.os ?? "Windows").trim(),
      agent_version: String(body?.agent_version ?? "2.0.0").trim(),
      paused: Boolean(body?.paused),
      gatot_ui_open: Boolean(body?.gatot_ui_open),
      model: String(body?.model ?? "gemini-4-carbon").trim(),
      metrics: body?.metrics ?? { cpu: 0, mem: 0, net: 0, gpu: -1, tmp: -1 },
      battery: body?.battery ?? null,
      system_info: body?.system_info ?? null,
      watchdog_events: Array.isArray(body?.watchdog_events)
        ? body.watchdog_events.map(String).slice(0, 5)
        : [],
      clipboard_history: Array.isArray(body?.clipboard_history)
        ? body.clipboard_history.slice(0, 15)
        : [],
      processes: Array.isArray(body?.processes) ? body.processes.slice(0, 12) : [],
      activity: Array.isArray(body?.activity) ? body.activity.slice(0, 15) : [],
      logs: Array.isArray(body?.logs) ? body.logs.slice(-25) : [],
    });

    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Heartbeat failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
