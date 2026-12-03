import { NextResponse } from "next/server";
import {
  completeFleetCommand,
  isFleetConfigured,
  resolveAgentTenant,
} from "@/lib/fleet";

export async function POST(req: Request) {
  const tenant = await resolveAgentTenant(req);
  if (!tenant.ok) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isFleetConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Supabase belum dikonfigurasi di Vercel." },
      { status: 503 }
    );
  }

  try {
    const body = await req.json();
    const commandId = String(body?.command_id ?? "").trim();
    const status = body?.status === "error" ? "error" : "done";
    if (!commandId) {
      return NextResponse.json(
        { ok: false, error: "command_id wajib diisi." },
        { status: 400 }
      );
    }

    await completeFleetCommand(
      commandId,
      status,
      body?.result ?? null,
      typeof body?.error === "string" ? body.error : undefined
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Result update failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
