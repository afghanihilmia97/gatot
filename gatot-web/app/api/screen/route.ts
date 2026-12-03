import { NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth";
import { fetchBridge } from "@/lib/bridge";
import { dispatchFleetCommand, isFleetConfigured, listFleetDevices } from "@/lib/fleet";

async function resolveDeviceId(requestedId: string | null): Promise<string | null> {
  if (requestedId) return requestedId;
  const devices = await listFleetDevices();
  return devices.find((d) => d.online)?.id ?? null;
}

export async function GET(req: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    if (isFleetConfigured()) {
      const { searchParams } = new URL(req.url);
      const deviceId = await resolveDeviceId(searchParams.get("deviceId"));
      const monitorIdx = Number(searchParams.get("monitor") ?? "1");
      if (!deviceId) {
        return NextResponse.json(
          { ok: false, error: "Tidak ada laptop yang online." },
          { status: 503 }
        );
      }
      const shot = await dispatchFleetCommand(
        deviceId,
        "screen",
        { monitor_idx: Number.isFinite(monitorIdx) ? monitorIdx : 1 },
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
