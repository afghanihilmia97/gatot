import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { fetchBridge } from "@/lib/bridge";
import { dispatchFleetCommand, isFleetConfigured, listFleetDevices } from "@/lib/fleet";

export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    if (isFleetConfigured()) {
      const { searchParams } = new URL(req.url);
      const requestedId = searchParams.get("deviceId");
      const devices = await listFleetDevices(ctx.userId);
      const deviceId = requestedId
        ? devices.find((d) => d.id === requestedId)?.id ?? null
        : devices.find((d) => d.online)?.id ?? null;
      if (!deviceId) {
        return NextResponse.json(
          { ok: false, error: "Tidak ada laptop yang online." },
          { status: 503 }
        );
      }
      const shot = await dispatchFleetCommand(deviceId, "camera", {}, 22_000);
      return NextResponse.json(shot);
    }

    const shot = await fetchBridge("/camera", { timeoutMs: 12000 });
    return NextResponse.json(shot);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal mengakses kamera.";
    return NextResponse.json(
      { ok: false, error: `Tidak bisa mengambil foto kamera laptop: ${message}` },
      { status: 503 }
    );
  }
}
