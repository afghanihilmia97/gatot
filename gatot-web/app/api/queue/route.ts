import { NextResponse } from "next/server";
import { isAdmin, isAuthenticated } from "@/lib/auth";
import {
  deleteQueuedCommand,
  enqueueOfflineCommand,
  type FleetCommandKind,
  isFleetConfigured,
  listQueuedCommands,
} from "@/lib/fleet";

export async function GET(req: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isFleetConfigured()) {
    return NextResponse.json({ ok: true, items: [] });
  }
  const { searchParams } = new URL(req.url);
  const deviceId = searchParams.get("deviceId")?.trim() || undefined;
  const items = await listQueuedCommands(deviceId);
  return NextResponse.json({ ok: true, items });
}

export async function POST(req: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const deviceId = String(body?.deviceId ?? "").trim();
  const kind = String(body?.kind ?? "command").trim() as FleetCommandKind;
  const payload =
    body?.payload && typeof body.payload === "object" ? body.payload : {};

  if (!deviceId) {
    return NextResponse.json({ ok: false, error: "Pilih laptop target dulu." }, { status: 400 });
  }
  try {
    const item = await enqueueOfflineCommand(deviceId, kind, payload);
    return NextResponse.json({
      ok: true,
      item,
      message: "Perintah dititipkan ke antrean offline. Otomatis dijalankan begitu laptop menyala.",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal mengantrekan perintah.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ ok: false, error: "id wajib diisi." }, { status: 400 });
  }
  await deleteQueuedCommand(id);
  return NextResponse.json({ ok: true });
}
