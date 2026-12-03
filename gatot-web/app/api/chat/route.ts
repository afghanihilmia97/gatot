import { NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth";
import {
  clearChatMessages,
  isFleetConfigured,
  listChatMessages,
} from "@/lib/fleet";

export async function GET() {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isFleetConfigured()) {
    return NextResponse.json({ ok: true, messages: [] });
  }
  const messages = await listChatMessages(40);
  return NextResponse.json({ ok: true, messages });
}

export async function DELETE() {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isFleetConfigured()) {
    return NextResponse.json({ ok: true });
  }
  try {
    await clearChatMessages();
    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal menghapus riwayat.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
