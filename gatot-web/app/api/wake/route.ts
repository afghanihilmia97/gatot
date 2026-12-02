import { NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth";
import { fetchBridge } from "@/lib/bridge";
import { dispatchFleetCommand, isFleetConfigured, listFleetDevices } from "@/lib/fleet";

export async function POST(req: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  try {
    if (isFleetConfigured()) {
      let deviceId = typeof body?.deviceId === "string" ? body.deviceId.trim() : "";
      if (!deviceId) {
        const devices = await listFleetDevices();
        deviceId = devices.find((d) => d.online)?.id ?? "";
      }
      if (!deviceId) {
        return NextResponse.json(
          { ok: false, error: "Tidak ada laptop yang online." },
          { status: 503 }
        );
      }
      const result = await dispatchFleetCommand(deviceId, "wake", {}, 15_000);
      return NextResponse.json(result);
    }

    const result = await fetchBridge("/wake", { method: "POST", timeoutMs: 8000 });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bridge tidak merespons.";
    return NextResponse.json(
      { ok: false, error: `Gagal membuka Gatot di PC: ${message}` },
      { status: 503 }
    );
  }
}
