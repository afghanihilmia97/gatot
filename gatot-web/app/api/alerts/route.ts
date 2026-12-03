import { NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth";
import {
  getAlertSettings,
  isFleetConfigured,
  saveAlertSettings,
  sendExternalAlert,
} from "@/lib/fleet";

export async function GET() {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isFleetConfigured()) {
    return NextResponse.json({ ok: false, error: "Mode Fleet belum aktif." }, { status: 503 });
  }
  try {
    const settings = await getAlertSettings();
    return NextResponse.json({ ok: true, settings });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal memuat pengaturan.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function POST(req: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isFleetConfigured()) {
    return NextResponse.json({ ok: false, error: "Mode Fleet belum aktif." }, { status: 503 });
  }

  const body = await req.json().catch(() => ({}));
  try {
    const patch = {
      telegram_bot_token: String(body?.telegram_bot_token ?? "").trim(),
      telegram_chat_id: String(body?.telegram_chat_id ?? "").trim(),
      webhook_url: String(body?.webhook_url ?? "").trim(),
      ram_threshold: Math.max(50, Math.min(99, Number(body?.ram_threshold ?? 90) || 90)),
      disk_threshold: Math.max(50, Math.min(99, Number(body?.disk_threshold ?? 90) || 90)),
      safe_wifi_ssid: String(body?.safe_wifi_ssid ?? "").trim(),
      alert_on_online: Boolean(body?.alert_on_online ?? true),
      alert_on_battery_full: Boolean(body?.alert_on_battery_full ?? true),
    };
    await saveAlertSettings(patch);

    let testSent: boolean | null = null;
    if (body?.sendTest) {
      const current = await getAlertSettings();
      testSent = await sendExternalAlert(
        current,
        "[Gatot Fleet] Tes notifikasi berhasil terhubung dari Gatot Remote Console."
      );
    }

    return NextResponse.json({ ok: true, testSent });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal menyimpan pengaturan.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
