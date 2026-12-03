import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { fetchBridge } from "@/lib/bridge";
import {
  dispatchFleetCommand,
  isFleetConfigured,
  listFleetDevices,
} from "@/lib/fleet";

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const rawDuration = Number(body?.duration ?? 10);
  const duration = Number.isFinite(rawDuration)
    ? Math.max(3, Math.min(Math.round(rawDuration), 20))
    : 10;
  const rawMonitor = Number(body?.monitor_idx ?? 1);
  const monitorIdx = Number.isFinite(rawMonitor) ? Math.max(0, Math.round(rawMonitor)) : 1;

  try {
    if (isFleetConfigured()) {
      const requestedId = typeof body?.deviceId === "string" ? body.deviceId.trim() : "";
      const devices = await listFleetDevices(ctx.userId);
      const deviceId = requestedId
        ? devices.find((d) => d.id === requestedId)?.id ?? ""
        : devices.find((d) => d.online)?.id ?? "";
      if (!deviceId) {
        return NextResponse.json(
          { ok: false, error: "Tidak ada laptop yang online." },
          { status: 503 }
        );
      }
      const clip = await dispatchFleetCommand(
        deviceId,
        "screen_record",
        { duration, monitor_idx: monitorIdx },
        (duration + 25) * 1000
      );
      return NextResponse.json(clip);
    }

    const clip = await fetchBridge("/screen-record", {
      method: "POST",
      body: { duration },
      timeoutMs: (duration + 20) * 1000,
    });
    return NextResponse.json(clip);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal merekam layar.";
    return NextResponse.json(
      { ok: false, error: `Tidak bisa merekam layar PC: ${message}` },
      { status: 503 }
    );
  }
}
