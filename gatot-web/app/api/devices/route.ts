import { NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth";
import {
  isFleetConfigured,
  recordAuditLog,
  updateDeviceMeta,
} from "@/lib/fleet";

export async function PATCH(req: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isFleetConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Mode Fleet Supabase belum aktif." },
      { status: 503 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const deviceId = typeof body?.deviceId === "string" ? body.deviceId.trim() : "";
  if (!deviceId) {
    return NextResponse.json(
      { ok: false, error: "deviceId wajib diisi." },
      { status: 400 }
    );
  }

  const patch: { display_name?: string | null; revoked?: boolean } = {};
  if (typeof body?.displayName === "string") {
    patch.display_name = body.displayName.trim().slice(0, 60) || null;
  }
  if (typeof body?.revoked === "boolean") {
    patch.revoked = body.revoked;
  }

  try {
    await updateDeviceMeta(deviceId, patch);
    await recordAuditLog(
      deviceId,
      patch.display_name || deviceId.slice(0, 8),
      "device_update",
      JSON.stringify(patch)
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal memperbarui device.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
