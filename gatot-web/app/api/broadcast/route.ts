import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import {
  dispatchFleetCommand,
  type FleetCommandKind,
  isFleetConfigured,
  listFleetDevices,
} from "@/lib/fleet";

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx.authenticated || ctx.role !== "admin") {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isFleetConfigured()) {
    return NextResponse.json({ ok: false, error: "Fleet belum aktif." }, { status: 503 });
  }

  const body = await req.json().catch(() => ({}));
  const kind = String(body?.kind ?? "").trim() as FleetCommandKind;
  if (!["power_action", "notify_popup", "wake"].includes(kind)) {
    return NextResponse.json(
      { ok: false, error: "Aksi broadcast tidak didukung." },
      { status: 400 }
    );
  }
  const payload =
    body?.payload && typeof body.payload === "object" ? body.payload : {};

  try {
    const devices = await listFleetDevices(ctx.userId);
    const onlineDevices = devices.filter((d) => d.online && !d.revoked);
    if (onlineDevices.length === 0) {
      return NextResponse.json(
        { ok: false, error: "Tidak ada laptop yang sedang online." },
        { status: 503 }
      );
    }

    const settled = await Promise.allSettled(
      onlineDevices.map((d) =>
        dispatchFleetCommand(d.id, kind, payload, 15_000, d.display_name || d.name)
      )
    );
    const succeeded = settled.filter((r) => r.status === "fulfilled").length;
    return NextResponse.json({
      ok: true,
      total: onlineDevices.length,
      succeeded,
      message: `Broadcast terkirim ke ${succeeded}/${onlineDevices.length} laptop online.`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Broadcast gagal.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
