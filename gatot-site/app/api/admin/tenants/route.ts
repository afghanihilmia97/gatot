import crypto from "crypto";
import { NextResponse } from "next/server";
import { isSupabaseConfigured, sbFetch } from "@/lib/supabase";

const PLAN_LIMITS: Record<string, { devices: number; aiQuota: number }> = {
  personal: { devices: 2, aiQuota: 200 },
  power: { devices: 5, aiQuota: 1000 },
  team: { devices: 25, aiQuota: 5000 },
  self_hosted: { devices: 50, aiQuota: 99999 },
};

function verifyAdminKey(req: Request): boolean {
  const expected = (
    process.env.GATOT_ADMIN_PASSCODE ??
    process.env.GATOT_WEB_PASSCODE ??
    ""
  ).trim();
  if (!expected) return false;
  const candidate = (req.headers.get("x-admin-passcode") ?? "").trim();
  const a = Buffer.from(candidate, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  if (!verifyAdminKey(req)) {
    return NextResponse.json({ ok: false, error: "Passcode admin salah." }, { status: 401 });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "Supabase belum dikonfigurasi." }, { status: 503 });
  }

  try {
    const [users, leads, invoices] = await Promise.all([
      sbFetch("gatot_saas_users?select=id,email,full_name,whatsapp,plan,status,device_limit,ai_quota_monthly,ai_used_month,created_at&order=created_at.desc&limit=100"),
      sbFetch("gatot_leads?select=*&order=created_at.desc&limit=100"),
      sbFetch("gatot_invoices?select=*&order=created_at.desc&limit=100").catch(() => []),
    ]);
    return NextResponse.json({
      ok: true,
      users: Array.isArray(users) ? users : [],
      leads: Array.isArray(leads) ? leads : [],
      invoices: Array.isArray(invoices) ? invoices : [],
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal memuat data admin.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  if (!verifyAdminKey(req)) {
    return NextResponse.json({ ok: false, error: "Passcode admin salah." }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const userId = String(body?.userId ?? "").trim();
  const plan = String(body?.plan ?? "").trim();
  const status = String(body?.status ?? "").trim();

  if (!userId) {
    return NextResponse.json({ ok: false, error: "userId wajib diisi." }, { status: 400 });
  }

  const patch: Record<string, unknown> = {};
  if (plan && plan in PLAN_LIMITS) {
    patch.plan = plan;
    patch.device_limit = PLAN_LIMITS[plan].devices;
    patch.ai_quota_monthly = PLAN_LIMITS[plan].aiQuota;
  }
  if (["early_access", "active", "suspended"].includes(status)) {
    patch.status = status;
  }

  try {
    await sbFetch(`gatot_saas_users?id=eq.${encodeURIComponent(userId)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(patch),
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal memperbarui tenant.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
