import { NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth";
import {
  createSchedule,
  deleteSchedule,
  isFleetConfigured,
  listSchedules,
} from "@/lib/fleet";

export async function GET(req: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isFleetConfigured()) {
    return NextResponse.json({ ok: true, schedules: [] });
  }
  const { searchParams } = new URL(req.url);
  const deviceId = searchParams.get("deviceId")?.trim() || undefined;
  try {
    const schedules = await listSchedules(deviceId);
    return NextResponse.json({ ok: true, schedules });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal memuat jadwal.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function POST(req: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isFleetConfigured()) {
    return NextResponse.json({ ok: false, error: "Fleet belum aktif." }, { status: 503 });
  }
  const body = await req.json().catch(() => ({}));
  const deviceId = String(body?.deviceId ?? "").trim();
  const label = String(body?.label ?? "").trim();
  const timeHhmm = String(body?.time_hhmm ?? "").trim();
  const kind = body?.kind;

  if (!deviceId || !label || !/^\d{2}:\d{2}$/.test(timeHhmm)) {
    return NextResponse.json(
      { ok: false, error: "Device, nama jadwal, dan jam (HH:MM) wajib diisi." },
      { status: 400 }
    );
  }
  if (!["command", "power_action", "notify_popup", "wake"].includes(kind)) {
    return NextResponse.json({ ok: false, error: "Jenis aksi tidak valid." }, { status: 400 });
  }

  try {
    const created = await createSchedule({
      device_id: deviceId,
      label,
      time_hhmm: timeHhmm,
      kind,
      payload: body?.payload && typeof body.payload === "object" ? body.payload : {},
    });
    return NextResponse.json({ ok: true, schedule: created });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal membuat jadwal.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ ok: false, error: "id wajib diisi." }, { status: 400 });
  }
  try {
    await deleteSchedule(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal menghapus jadwal.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
