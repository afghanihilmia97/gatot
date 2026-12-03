import { NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth";
import { callGeminiCloudFallback } from "@/lib/bridge";
import {
  dispatchFleetCommand,
  isFleetConfigured,
  listFleetDevices,
} from "@/lib/fleet";

export async function POST(req: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isFleetConfigured()) {
    return NextResponse.json({ ok: false, error: "Fleet belum aktif." }, { status: 503 });
  }

  const body = await req.json().catch(() => ({}));
  const rawNote = String(body?.text ?? "").trim();
  const title = String(body?.title ?? "").trim() || "Catatan-Rapat";
  const requestedId = String(body?.deviceId ?? "").trim();

  if (!rawNote) {
    return NextResponse.json(
      { ok: false, error: "Isi catatan tidak boleh kosong." },
      { status: 400 }
    );
  }

  try {
    const devices = await listFleetDevices();
    const target =
      devices.find((d) => d.id === requestedId) ||
      devices.find((d) => d.online) ||
      null;
    if (!target || !target.online) {
      return NextResponse.json(
        { ok: false, error: "Laptop target sedang offline." },
        { status: 503 }
      );
    }

    const formatted = await callGeminiCloudFallback(
      `Rapikan catatan suara/rapat berikut menjadi dokumen Markdown terstruktur dengan bagian: # ${title}, ## Ringkasan, ## Poin Penting, dan ## Daftar Tugas (Action Items).\n\nCatatan mentah:\n${rawNote}`,
      []
    );

    const safeSlug = title.replace(/[^a-zA-Z0-9-_ ]/g, "").trim().replace(/\s+/g, "-") || "note";
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    const filename = `${safeSlug}-${stamp}.md`;
    const b64 = Buffer.from(formatted.reply, "utf8").toString("base64");

    const uploadRes = await dispatchFleetCommand(
      target.id,
      "fs_upload",
      {
        root: "documents",
        subpath: "GatotNotes",
        filename,
        content_base64: b64,
      },
      25_000,
      target.display_name || target.name
    );

    return NextResponse.json({
      ok: true,
      filename,
      savedTo: uploadRes.saved_to || `Documents/GatotNotes/${filename}`,
      markdown: formatted.reply,
      model: formatted.model,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal menyimpan dokumen.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
