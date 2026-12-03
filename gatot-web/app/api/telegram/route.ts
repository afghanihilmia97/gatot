import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { callGeminiCloudFallback } from "@/lib/bridge";
import {
  dispatchFleetCommand,
  getAlertSettings,
  isFleetConfigured,
  listFleetDevices,
} from "@/lib/fleet";

async function tgSendMessage(token: string, chatId: string, text: string) {
  await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 4000) }),
  });
}

async function tgSendPhoto(token: string, chatId: string, base64Jpeg: string, caption: string) {
  const bytes = Buffer.from(base64Jpeg, "base64");
  const form = new FormData();
  form.append("chat_id", chatId);
  form.append("caption", caption);
  form.append("photo", new Blob([bytes], { type: "image/jpeg" }), "screen.jpg");
  await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendPhoto`, {
    method: "POST",
    body: form,
  });
}

export async function PUT(req: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }
  const settings = await getAlertSettings();
  if (!settings.telegram_bot_token) {
    return NextResponse.json(
      { ok: false, error: "Isi Telegram Bot Token dulu lalu klik Simpan Pengaturan." },
      { status: 400 }
    );
  }
  const origin = new URL(req.url).origin;
  const webhookUrl = `${origin}/api/telegram`;
  const res = await fetch(
    `https://api.telegram.org/bot${encodeURIComponent(settings.telegram_bot_token)}/setWebhook`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: webhookUrl }),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    return NextResponse.json(
      { ok: false, error: data?.description || "Gagal mendaftarkan webhook Telegram." },
      { status: 500 }
    );
  }
  return NextResponse.json({
    ok: true,
    webhookUrl,
    message: `Bot Telegram 2 arah aktif di ${webhookUrl}. Coba kirim /status atau /screen ke bot kamu!`,
  });
}

export async function POST(req: Request) {
  if (!isFleetConfigured()) {
    return NextResponse.json({ ok: true });
  }
  const settings = await getAlertSettings();
  if (!settings.telegram_bot_token || !settings.telegram_chat_id) {
    return NextResponse.json({ ok: true });
  }

  const update = await req.json().catch(() => ({}));
  const msg = update?.message;
  const chatId = String(msg?.chat?.id ?? "").trim();
  const text = String(msg?.text ?? "").trim();

  if (!chatId || !text || chatId !== settings.telegram_chat_id.trim()) {
    return NextResponse.json({ ok: true });
  }

  const token = settings.telegram_bot_token;
  try {
    const devices = await listFleetDevices();
    const online = devices.find((d) => d.online && !d.revoked);

    if (text === "/start" || text === "/help") {
      await tgSendMessage(
        token,
        chatId,
        "Gatot Remote Bot aktif!\nPerintah cepat:\n/status - Cek semua laptop\n/screen - Ambil foto layar\n/lock - Kunci layar laptop\n/cleanup - Bersihkan Temp & Recycle Bin\nAtau ketik perintah bebas (mis. 'Buka Chrome')."
      );
      return NextResponse.json({ ok: true });
    }

    if (text === "/status") {
      const lines = devices.map((d) => {
        const label = d.display_name || d.name;
        const st = d.online ? "ONLINE" : "OFFLINE";
        const m = d.metrics ? `CPU ${d.metrics.cpu}% | RAM ${d.metrics.mem}%` : "-";
        return `- ${label} [${st}] ${m}`;
      });
      await tgSendMessage(token, chatId, `Status Fleet Gatot:\n${lines.join("\n") || "Belum ada laptop."}`);
      return NextResponse.json({ ok: true });
    }

    if (!online) {
      const cloud = await callGeminiCloudFallback(text, []);
      await tgSendMessage(token, chatId, `[Cloud Fallback - PC Offline]\n${cloud.reply}`);
      return NextResponse.json({ ok: true });
    }

    const devName = online.display_name || online.name;
    if (text === "/screen") {
      const shot = await dispatchFleetCommand(online.id, "screen", { monitor_idx: 1 }, 20_000, devName);
      await tgSendPhoto(token, chatId, String(shot.image_base64 ?? ""), `Layar ${devName}`);
      return NextResponse.json({ ok: true });
    }
    if (text === "/lock") {
      await dispatchFleetCommand(online.id, "power_action", { action: "lock" }, 15_000, devName);
      await tgSendMessage(token, chatId, `Layar ${devName} berhasil dikunci.`);
      return NextResponse.json({ ok: true });
    }
    if (text === "/cleanup") {
      const res = await dispatchFleetCommand(online.id, "smart_cleanup", {}, 25_000, devName);
      await tgSendMessage(token, chatId, String(res.message ?? "Cleanup selesai."));
      return NextResponse.json({ ok: true });
    }

    const res = await dispatchFleetCommand(online.id, "command", { text, history: [] }, 40_000, devName);
    await tgSendMessage(token, chatId, `[${devName}]\n${String(res.reply ?? "Selesai.")}`);
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Terjadi kesalahan.";
    await tgSendMessage(token, chatId, `Error: ${errMsg}`);
  }

  return NextResponse.json({ ok: true });
}
