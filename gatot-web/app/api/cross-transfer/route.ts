import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import {
  dispatchFleetCommand,
  isFleetConfigured,
  listFleetDevices,
} from "@/lib/fleet";

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx.authenticated || ctx.role !== "admin") {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }
  if (!isFleetConfigured()) {
    return NextResponse.json({ ok: false, error: "Fleet belum aktif." }, { status: 503 });
  }

  const body = await req.json().catch(() => ({}));
  const sourceId = String(body?.sourceDeviceId ?? "").trim();
  const targetId = String(body?.targetDeviceId ?? "").trim();
  const mode = body?.mode === "file" ? "file" : "clipboard";

  if (!sourceId || !targetId || sourceId === targetId) {
    return NextResponse.json(
      { ok: false, error: "Pilih 2 laptop yang berbeda (sumber dan tujuan)." },
      { status: 400 }
    );
  }

  try {
    const devices = await listFleetDevices(ctx.userId);
    const src = devices.find((d) => d.id === sourceId && d.online);
    const dst = devices.find((d) => d.id === targetId && d.online);
    if (!src || !dst) {
      return NextResponse.json(
        { ok: false, error: "Kedua laptop harus sedang online untuk transfer langsung." },
        { status: 503 }
      );
    }

    if (mode === "clipboard") {
      const clip = await dispatchFleetCommand(src.id, "clipboard_get", {}, 15_000, src.display_name || src.name);
      const text = String(clip.text ?? "");
      if (!text) {
        return NextResponse.json({ ok: false, error: "Clipboard laptop sumber sedang kosong." }, { status: 400 });
      }
      await dispatchFleetCommand(dst.id, "clipboard_set", { text }, 15_000, dst.display_name || dst.name);
      return NextResponse.json({
        ok: true,
        message: `Clipboard (${text.length} karakter) berhasil dikirim dari ${src.display_name || src.name} ke ${dst.display_name || dst.name}.`,
      });
    }

    const root = String(body?.root ?? "desktop");
    const subpath = String(body?.subpath ?? "").trim();
    if (!subpath) {
      return NextResponse.json({ ok: false, error: "Path file sumber wajib diisi." }, { status: 400 });
    }
    const dl = await dispatchFleetCommand(src.id, "fs_download", { root, subpath }, 25_000, src.display_name || src.name);
    await dispatchFleetCommand(
      dst.id,
      "fs_upload",
      {
        root: "downloads",
        subpath: "GatotDrop",
        filename: String(dl.name ?? "file.bin"),
        content_base64: String(dl.content_base64 ?? ""),
      },
      25_000,
      dst.display_name || dst.name
    );
    return NextResponse.json({
      ok: true,
      message: `File ${dl.name} berhasil dikirim ke Downloads/GatotDrop di ${dst.display_name || dst.name}.`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Transfer lintas laptop gagal.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
