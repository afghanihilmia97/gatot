import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { callGeminiCloudFallback } from "@/lib/bridge";
import {
  dispatchFleetCommand,
  isFleetConfigured,
  listFleetDevices,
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
  const query = String(body?.query ?? "").trim();
  const requestedId = String(body?.deviceId ?? "").trim();
  if (!query) {
    return NextResponse.json({ ok: false, error: "Pertanyaan wajib diisi." }, { status: 400 });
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

    const ragRes = await dispatchFleetCommand(
      target.id,
      "rag_search",
      { query },
      25_000,
      target.display_name || target.name
    );
    const matches = Array.isArray(ragRes.matches)
      ? (ragRes.matches as Array<{ name: string; file: string; excerpt: string }>)
      : [];

    if (matches.length === 0) {
      return NextResponse.json({
        ok: true,
        reply: `Saya sudah memindai ${ragRes.files_scanned ?? 0} dokumen di Documents & Desktop, tetapi belum menemukan isi yang cocok dengan "${query}".`,
        sources: [],
      });
    }

    const contextBlock = matches
      .map((m, i) => `[Dokumen ${i + 1}: ${m.name}]\n${m.excerpt}`)
      .join("\n\n---\n\n");

    const ai = await callGeminiCloudFallback(
      `Jawab pertanyaan user secara akurat HANYA berdasarkan kutipan dokumen lokal berikut, dan sebutkan nama file sumbernya.\n\nPertanyaan: ${query}\n\nKutipan Dokumen:\n${contextBlock}`,
      []
    );

    return NextResponse.json({
      ok: true,
      reply: ai.reply,
      model: ai.model,
      filesScanned: ragRes.files_scanned ?? 0,
      sources: matches.map((m) => m.name),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Pencarian Second Brain gagal.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
