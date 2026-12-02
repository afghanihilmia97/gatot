import { NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth";
import {
  callGeminiCloudFallback,
  type ChatHistoryItem,
  fetchBridge,
  getBridgeConfig,
} from "@/lib/bridge";
import {
  dispatchFleetCommand,
  isFleetConfigured,
  listFleetDevices,
} from "@/lib/fleet";

export async function POST(req: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  const target =
    body?.target === "pc" || body?.target === "cloud" ? body.target : "auto";
  const requestedDeviceId =
    typeof body?.deviceId === "string" ? body.deviceId.trim() : "";
  const history: ChatHistoryItem[] = Array.isArray(body?.history)
    ? body.history
        .filter(
          (m: unknown): m is ChatHistoryItem =>
            Boolean(m) &&
            typeof m === "object" &&
            ((m as ChatHistoryItem).role === "user" ||
              (m as ChatHistoryItem).role === "assistant") &&
            typeof (m as ChatHistoryItem).content === "string"
        )
        .slice(-8)
    : [];

  if (!text) {
    return NextResponse.json(
      { ok: false, error: "Pesan tidak boleh kosong." },
      { status: 400 }
    );
  }

  const cfg = getBridgeConfig();

  if (target === "cloud") {
    try {
      const cloud = await callGeminiCloudFallback(text, history);
      return NextResponse.json({
        ok: true,
        reply: cloud.reply,
        source: "vercel-cloud",
        model: cloud.model,
        toolsUsed: [],
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal menghubungi Gemini.";
      return NextResponse.json({ ok: false, error: msg }, { status: 502 });
    }
  }

  if (isFleetConfigured()) {
    try {
      const devices = await listFleetDevices();
      const targetDevice =
        devices.find((d) => d.id === requestedDeviceId) ||
        devices.find((d) => d.online) ||
        null;

      if (!targetDevice || !targetDevice.online) {
        const offlineMsg = targetDevice
          ? `Laptop ${targetDevice.name} sedang offline`
          : "Belum ada laptop online";
        if (target === "pc") {
          return NextResponse.json({ ok: false, error: offlineMsg }, { status: 503 });
        }
        if (cfg.geminiFallbackReady) {
          const cloud = await callGeminiCloudFallback(text, history);
          return NextResponse.json({
            ok: true,
            reply: cloud.reply,
            source: "vercel-cloud",
            model: cloud.model,
            toolsUsed: [],
            fallbackReason: offlineMsg,
            timestamp: new Date().toISOString(),
          });
        }
        return NextResponse.json({ ok: false, error: offlineMsg }, { status: 503 });
      }

      const result = await dispatchFleetCommand(
        targetDevice.id,
        "command",
        { text, history },
        45_000
      );
      return NextResponse.json({
        ok: true,
        reply: String(result.reply ?? "Perintah selesai dijalankan."),
        source: "pc-bridge",
        pcName: String(result.pc_name ?? targetDevice.name),
        model: String(result.model ?? cfg.geminiModel),
        toolsUsed: Array.isArray(result.tools_used) ? result.tools_used : [],
        timestamp: String(result.timestamp ?? new Date().toISOString()),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal mengeksekusi di laptop.";
      if (target === "pc" || !cfg.geminiFallbackReady) {
        return NextResponse.json({ ok: false, error: msg }, { status: 503 });
      }
      try {
        const cloud = await callGeminiCloudFallback(text, history);
        return NextResponse.json({
          ok: true,
          reply: cloud.reply,
          source: "vercel-cloud",
          model: cloud.model,
          toolsUsed: [],
          fallbackReason: msg,
          timestamp: new Date().toISOString(),
        });
      } catch (cloudErr) {
        const cMsg = cloudErr instanceof Error ? cloudErr.message : "Cloud gagal";
        return NextResponse.json({ ok: false, error: `${msg} | ${cMsg}` }, { status: 502 });
      }
    }
  }

  if (cfg.bridgeConfigured) {
    try {
      const result = await fetchBridge("/command", {
        method: "POST",
        body: { text, history },
        timeoutMs: 45000,
      });
      return NextResponse.json({
        ok: true,
        reply: result.reply,
        source: "pc-bridge",
        pcName: result.pc_name || "Windows PC",
        model: result.model || cfg.geminiModel,
        toolsUsed: Array.isArray(result.tools_used) ? result.tools_used : [],
        timestamp: result.timestamp || new Date().toISOString(),
      });
    } catch (bridgeErr) {
      const bridgeMsg =
        bridgeErr instanceof Error ? bridgeErr.message : "Bridge offline";

      if (target === "pc") {
        return NextResponse.json(
          {
            ok: false,
            error: `PC lokal tidak terjangkau (${bridgeMsg}).`,
          },
          { status: 503 }
        );
      }

      if (cfg.geminiFallbackReady) {
        try {
          const cloud = await callGeminiCloudFallback(text, history);
          return NextResponse.json({
            ok: true,
            reply: cloud.reply,
            source: "vercel-cloud",
            model: cloud.model,
            toolsUsed: [],
            fallbackReason: `PC offline (${bridgeMsg})`,
            timestamp: new Date().toISOString(),
          });
        } catch (cloudErr) {
          const cloudMsg =
            cloudErr instanceof Error ? cloudErr.message : "Cloud fallback gagal";
          return NextResponse.json(
            {
              ok: false,
              error: `PC offline (${bridgeMsg}) dan fallback Gemini gagal (${cloudMsg}).`,
            },
            { status: 502 }
          );
        }
      }

      return NextResponse.json(
        {
          ok: false,
          error: `PC offline (${bridgeMsg}) dan GEMINI_API_KEY belum diisi untuk fallback cloud.`,
        },
        { status: 503 }
      );
    }
  }

  if (target === "pc") {
    return NextResponse.json(
      { ok: false, error: "Belum ada laptop atau bridge yang dikonfigurasi." },
      { status: 503 }
    );
  }

  try {
    const cloud = await callGeminiCloudFallback(text, history);
    return NextResponse.json({
      ok: true,
      reply: cloud.reply,
      source: "vercel-cloud",
      model: cloud.model,
      toolsUsed: [],
      fallbackReason: "Memakai Gemini Cloud",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal menghubungi Gemini.";
    return NextResponse.json({ ok: false, error: msg }, { status: 502 });
  }
}
