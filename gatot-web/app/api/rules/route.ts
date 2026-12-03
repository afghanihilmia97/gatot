import { NextResponse } from "next/server";
import { isAdmin, isAuthenticated } from "@/lib/auth";
import {
  createRule,
  deleteRule,
  isFleetConfigured,
  listRules,
} from "@/lib/fleet";

export async function GET(req: Request) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isFleetConfigured()) {
    return NextResponse.json({ ok: true, rules: [] });
  }
  const { searchParams } = new URL(req.url);
  const deviceId = searchParams.get("deviceId")?.trim() || undefined;
  const rules = await listRules(deviceId);
  return NextResponse.json({ ok: true, rules });
}

export async function POST(req: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const deviceId = String(body?.deviceId ?? "").trim();
  const name = String(body?.name ?? "").trim();
  const conditionType = body?.condition_type;
  const threshold = Number(body?.threshold ?? 20);
  const actionKind = body?.action_kind;
  const actionPayload =
    body?.action_payload && typeof body.action_payload === "object"
      ? body.action_payload
      : {};

  if (!deviceId || !name) {
    return NextResponse.json({ ok: false, error: "Device dan nama aturan wajib diisi." }, { status: 400 });
  }
  try {
    const rule = await createRule({
      device_id: deviceId,
      name,
      condition_type: conditionType,
      threshold,
      action_kind: actionKind,
      action_payload: actionPayload,
    });
    return NextResponse.json({ ok: true, rule });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal membuat aturan.";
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
  await deleteRule(id);
  return NextResponse.json({ ok: true });
}
