import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { callGeminiCloudFallback } from "@/lib/bridge";
import {
  getAlertSettings,
  isFleetConfigured,
  listFleetDevices,
  sendExternalAlert,
} from "@/lib/fleet";

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isFleetConfigured()) {
    return NextResponse.json({ ok: false, error: "Fleet belum aktif." }, { status: 503 });
  }

  const body = await req.json().catch(() => ({}));
  const sendToTelegram = Boolean(body?.sendToTelegram);

  try {
    const devices = await listFleetDevices(ctx.userId);
    const summaryLines = devices.map((d) => {
      const name = d.display_name || d.name;
      const status = d.online ? "Online" : "Offline";
      const metrics = d.metrics ? `CPU ${d.metrics.cpu}%, RAM ${d.metrics.mem}%` : "tidak ada data";
      const bat =
        d.battery?.present && d.battery.percent !== null
          ? `Baterai ${d.battery.percent}% (${d.battery.plugged ? "Cas" : "Baterai"})`
          : "PC/tanpa baterai";
      const topApp = d.activity?.[0] ? `App terlama: ${d.activity[0].app}` : "belum ada aktivitas";
      return `- ${name} (${status}): ${metrics}, ${bat}, ${topApp}`;
    });

    const ai = await callGeminiCloudFallback(
      `Buat ringkasan Morning Briefing singkat & padat (maksimal 5 poin dalam bahasa Indonesia) dari status fleet laptop berikut, beserta rekomendasi tindakan jika ada RAM/baterai/disk yang perlu diperhatikan:\n\n${summaryLines.join("\n") || "Belum ada laptop terdaftar."}`,
      []
    );

    let telegramSent = false;
    if (sendToTelegram) {
      const settings = await getAlertSettings();
      telegramSent = await sendExternalAlert(
        settings,
        `[Gatot Daily Briefing]\n\n${ai.reply}`
      );
    }

    return NextResponse.json({
      ok: true,
      briefing: ai.reply,
      model: ai.model,
      telegramSent,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal membuat Daily Briefing.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
