import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { fetchBridge } from "@/lib/bridge";
import { dispatchFleetCommand, isFleetConfigured, listFleetDevices } from "@/lib/fleet";

async function resolveDeviceId(
  requestedId: string | null,
  ownerId: string | null
): Promise<string | null> {
  const devices = await listFleetDevices(ownerId);
  if (requestedId) {
    const match = devices.find((d) => d.id === requestedId);
    return match ? match.id : null;
  }
  return devices.find((d) => d.online)?.id ?? null;
}

export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    if (isFleetConfigured()) {
      const { searchParams } = new URL(req.url);
      const deviceId = await resolveDeviceId(searchParams.get("deviceId"), ctx.userId);
      const monitorIdx = Number(searchParams.get("monitor") ?? "1");
      const quality = Number(searchParams.get("quality") ?? "68");
      const maxWidth = Number(searchParams.get("maxWidth") ?? "1280");
      if (!deviceId) {
        return NextResponse.json(
          { ok: false, error: "Tidak ada laptop yang online." },
          { status: 503 }
        );
      }
      const shot = await dispatchFleetCommand(
        deviceId,
        "screen",
        {
          monitor_idx: Number.isFinite(monitorIdx) ? monitorIdx : 1,
          quality: Number.isFinite(quality) ? quality : 68,
          max_width: Number.isFinite(maxWidth) ? maxWidth : 1280,
        },
        20_000
      );
      return NextResponse.json(shot);
    }

    const shot = await fetchBridge("/screen", { timeoutMs: 9000 });
    return NextResponse.json(shot);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal mengambil screenshot.";
    return NextResponse.json(
      { ok: false, error: `Tidak bisa mengambil layar PC: ${message}` },
      { status: 503 }
    );
  }
}
