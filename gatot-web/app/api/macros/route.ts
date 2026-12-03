import { NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth";
import {
  createMacro,
  deleteMacro,
  isFleetConfigured,
  listMacros,
} from "@/lib/fleet";

export async function GET() {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isFleetConfigured()) {
    return NextResponse.json({ ok: true, macros: [] });
  }
  const macros = await listMacros();
  return NextResponse.json({ ok: true, macros });
}

export async function POST(req: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isFleetConfigured()) {
    return NextResponse.json({ ok: false, error: "Fleet belum aktif." }, { status: 503 });
  }
  const body = await req.json().catch(() => ({}));
  const name = String(body?.name ?? "").trim();
  const kind = String(body?.kind ?? "command").trim();
  const payload =
    body?.payload && typeof body.payload === "object" ? body.payload : {};

  if (!name) {
    return NextResponse.json({ ok: false, error: "Nama makro wajib diisi." }, { status: 400 });
  }
  try {
    const macro = await createMacro({ name, kind, payload });
    return NextResponse.json({ ok: true, macro });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal menyimpan makro.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ ok: false, error: "id wajib diisi." }, { status: 400 });
  }
  try {
    await deleteMacro(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal menghapus makro.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
