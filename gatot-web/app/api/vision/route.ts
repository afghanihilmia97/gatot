import { NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth";
import { fetchBridge, getBridgeConfig } from "@/lib/bridge";
import {
  dispatchFleetCommand,
  isFleetConfigured,
  listFleetDevices,
} from "@/lib/fleet";

const VISION_MODELS = [
  "gemini-4-carbon",
  "gemini-4-neon",
  "gemini-4-hydrogen",
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
];

export async function POST(req: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const cfg = getBridgeConfig();
  if (!cfg.geminiKey) {
    return NextResponse.json(
      { ok: false, error: "GEMINI_API_KEY belum diatur di Vercel." },
      { status: 503 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const question =
    typeof body?.question === "string" && body.question.trim()
      ? body.question.trim()
      : "Jelaskan secara singkat apa yang sedang tampil di layar laptop ini, apakah ada error atau hal penting, dan beri saran jika perlu.";
  let imageBase64 =
    typeof body?.image_base64 === "string" ? body.image_base64.trim() : "";
  let mime = typeof body?.mime === "string" ? body.mime.trim() : "image/jpeg";

  try {
    if (!imageBase64) {
      if (isFleetConfigured()) {
        const devices = await listFleetDevices();
        const requestedId =
          typeof body?.deviceId === "string" ? body.deviceId.trim() : "";
        const target =
          devices.find((d) => d.id === requestedId) ||
          devices.find((d) => d.online) ||
          null;
        if (!target || !target.online) {
          return NextResponse.json(
            { ok: false, error: "Laptop sedang offline, tidak bisa mengambil layar." },
            { status: 503 }
          );
        }
        const shot = await dispatchFleetCommand(
          target.id,
          "screen",
          {},
          20_000,
          target.display_name || target.name
        );
        imageBase64 = String(shot.image_base64 ?? "");
        mime = String(shot.mime ?? "image/jpeg");
      } else {
        const shot = await fetchBridge("/screen", { timeoutMs: 9000 });
        imageBase64 = String(shot.image_base64 ?? "");
        mime = String(shot.mime ?? "image/jpeg");
      }
    }

    if (!imageBase64) {
      return NextResponse.json(
        { ok: false, error: "Gambar layar kosong." },
        { status: 400 }
      );
    }

    const models = Array.from(new Set([cfg.geminiModel, ...VISION_MODELS]));
    let lastErr = "Gagal menganalisis gambar.";

    for (const model of models) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(cfg.geminiKey)}`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                { inlineData: { mimeType: mime, data: imageBase64 } },
                { text: question },
              ],
            },
          ],
        }),
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        lastErr = data?.error?.message || `HTTP ${res.status}`;
        if (res.status === 429 || res.status === 404 || res.status === 403 || res.status === 503) {
          continue;
        }
        break;
      }
      const parts = data?.candidates?.[0]?.content?.parts ?? [];
      const reply = parts
        .map((p: { text?: string }) => p.text ?? "")
        .join("")
        .trim();
      return NextResponse.json({
        ok: true,
        reply: reply || "Tidak ada hasil analisis.",
        model,
        timestamp: new Date().toISOString(),
      });
    }

    return NextResponse.json({ ok: false, error: lastErr }, { status: 502 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Analisis layar gagal.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
