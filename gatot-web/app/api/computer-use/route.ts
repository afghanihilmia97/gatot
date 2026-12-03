import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { getBridgeConfig } from "@/lib/bridge";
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
];

async function planNextAction(
  apiKey: string,
  preferredModel: string,
  goal: string,
  imageBase64: string,
  historySteps: string[]
): Promise<{
  action: "click" | "type" | "hotkey" | "done" | "confirm_required";
  x_ratio?: number;
  y_ratio?: number;
  text?: string;
  hotkey?: string;
  reason: string;
}> {
  const models = Array.from(new Set([preferredModel, ...VISION_MODELS]));
  const prompt = [
    `User goal on Windows desktop: "${goal}"`,
    historySteps.length > 0
      ? `Previous steps taken:\n${historySteps.join("\n")}`
      : "No steps taken yet.",
    "Look at the screenshot and decide the SINGLE next safe action.",
    "NEVER perform destructive actions (delete files, transfer money, checkout, submit passwords). If the next step is sensitive, return action='confirm_required'.",
    "Return ONLY valid JSON with one of:",
    '{"action":"click","x_ratio":0.5,"y_ratio":0.5,"reason":"..."}',
    '{"action":"type","text":"...","reason":"..."}',
    '{"action":"hotkey","hotkey":"enter|esc|alt+tab|win+d|ctrl+s","reason":"..."}',
    '{"action":"done","reason":"Short summary of what was accomplished"}',
    '{"action":"confirm_required","reason":"Why user confirmation is needed"}',
  ].join("\n");

  for (const model of models) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                { inlineData: { mimeType: "image/jpeg", data: imageBase64 } },
                { text: prompt },
              ],
            },
          ],
        }),
        cache: "no-store",
      }
    );
    if (!res.ok) continue;
    const data = await res.json().catch(() => ({}));
    const raw = (data?.candidates?.[0]?.content?.parts ?? [])
      .map((p: { text?: string }) => p.text ?? "")
      .join("")
      .replace(/```(?:json)?/gi, "")
      .replace(/```/g, "")
      .trim();
    try {
      return JSON.parse(raw);
    } catch {
      return { action: "done", reason: raw || "Selesai." };
    }
  }
  throw new Error("Semua model Vision sedang terkena limit.");
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (ctx.role !== "admin") {
    return NextResponse.json({ ok: false, error: "Hanya Admin yang bisa menjalankan Computer-Use Agent." }, { status: 403 });
  }
  if (!isFleetConfigured()) {
    return NextResponse.json({ ok: false, error: "Fleet belum aktif." }, { status: 503 });
  }

  const cfg = getBridgeConfig();
  if (!cfg.geminiKey) {
    return NextResponse.json({ ok: false, error: "GEMINI_API_KEY belum diatur." }, { status: 503 });
  }

  const body = await req.json().catch(() => ({}));
  const goal = String(body?.goal ?? "").trim();
  const requestedId = String(body?.deviceId ?? "").trim();
  const maxSteps = Math.max(1, Math.min(Number(body?.maxSteps ?? 3) || 3, 4));

  if (!goal) {
    return NextResponse.json({ ok: false, error: "Tujuan tugas wajib diisi." }, { status: 400 });
  }

  try {
    const devices = await listFleetDevices(ctx.userId);
    const target =
      devices.find((d) => d.id === requestedId) ||
      devices.find((d) => d.online) ||
      null;
    if (!target || !target.online) {
      return NextResponse.json({ ok: false, error: "Laptop target sedang offline." }, { status: 503 });
    }

    const label = target.display_name || target.name;
    const steps: string[] = [];

    for (let step = 1; step <= maxSteps; step++) {
      const shot = await dispatchFleetCommand(
        target.id,
        "screen",
        { monitor_idx: 1 },
        18_000,
        label
      );
      const b64 = String(shot.image_base64 ?? "");
      if (!b64) break;

      const plan = await planNextAction(cfg.geminiKey, cfg.geminiModel, goal, b64, steps);

      if (plan.action === "done" || plan.action === "confirm_required") {
        steps.push(`Step ${step} [${plan.action}]: ${plan.reason}`);
        break;
      }

      if (plan.action === "click") {
        await dispatchFleetCommand(
          target.id,
          "remote_click",
          { x_ratio: plan.x_ratio ?? 0.5, y_ratio: plan.y_ratio ?? 0.5, button: "left", monitor_idx: 1 },
          15_000,
          label
        );
        steps.push(`Step ${step} [click]: ${plan.reason}`);
      } else if (plan.action === "type") {
        await dispatchFleetCommand(
          target.id,
          "remote_keys",
          { text: plan.text ?? "" },
          15_000,
          label
        );
        steps.push(`Step ${step} [type]: ${plan.reason}`);
      } else if (plan.action === "hotkey") {
        await dispatchFleetCommand(
          target.id,
          "remote_keys",
          { hotkey: plan.hotkey ?? "enter" },
          15_000,
          label
        );
        steps.push(`Step ${step} [hotkey ${plan.hotkey}]: ${plan.reason}`);
      }

      await new Promise((r) => setTimeout(r, 800));
    }

    return NextResponse.json({
      ok: true,
      goal,
      steps,
      summary: steps[steps.length - 1] || "Computer-Use Agent selesai.",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Computer-Use gagal.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
