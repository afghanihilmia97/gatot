import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  getCookieOptions,
  hashPassword,
  SESSION_COOKIE,
  signSession,
} from "@/lib/saas-auth";
import { isSupabaseConfigured, notifyOwnerTelegram, sbFetch } from "@/lib/supabase";

const PLAN_CONFIG = {
  personal: { devices: 2, aiQuota: 200, amountIdr: 59000 },
  power: { devices: 5, aiQuota: 1000, amountIdr: 149000 },
  team: { devices: 25, aiQuota: 5000, amountIdr: 490000 },
  self_hosted: { devices: 50, aiQuota: 99999, amountIdr: 490000 },
} as const;

type ValidPlan = keyof typeof PLAN_CONFIG;

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const fullName = String(body?.fullName ?? "").trim();
  const email = String(body?.email ?? "").trim().toLowerCase();
  const whatsapp = String(body?.whatsapp ?? "").trim();
  const password = String(body?.password ?? "");
  const rawPlan = String(body?.plan ?? "power").trim();
  const plan: ValidPlan =
    rawPlan in PLAN_CONFIG ? (rawPlan as ValidPlan) : "power";

  if (!fullName || !email || !email.includes("@")) {
    return NextResponse.json(
      { ok: false, error: "Nama lengkap dan email valid wajib diisi." },
      { status: 400 }
    );
  }
  if (password.length < 8) {
    return NextResponse.json(
      { ok: false, error: "Password minimal 8 karakter." },
      { status: 400 }
    );
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Database akun SaaS belum dikonfigurasi di server." },
      { status: 503 }
    );
  }

  try {
    const existing = await sbFetch<Array<{ id: string }>>(
      `gatot_saas_users?select=id&email=eq.${encodeURIComponent(email)}&limit=1`
    );
    if (Array.isArray(existing) && existing.length > 0) {
      return NextResponse.json(
        { ok: false, error: "Email ini sudah terdaftar. Silakan masuk (Login)." },
        { status: 409 }
      );
    }

    const cfg = PLAN_CONFIG[plan];
    const agentSecret = crypto.randomBytes(20).toString("hex");
    const passwordHash = hashPassword(password);

    const created = await sbFetch<
      Array<{
        id: string;
        email: string;
        full_name: string;
        plan: ValidPlan;
        status: string;
        agent_secret: string;
        device_limit: number;
      }>
    >("gatot_saas_users", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        email,
        full_name: fullName,
        whatsapp,
        password_hash: passwordHash,
        plan,
        status: "early_access",
        agent_secret: agentSecret,
        device_limit: cfg.devices,
        ai_quota_monthly: cfg.aiQuota,
        ai_used_month: 0,
      }),
    });

    const user = created?.[0];
    if (!user) throw new Error("Gagal membuat akun.");

    await sbFetch("gatot_invoices", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        user_id: user.id,
        plan,
        amount_idr: cfg.amountIdr,
        status: "pending",
        note: "Pendaftaran akun Gatot SaaS",
      }),
    }).catch(() => {});

    await notifyOwnerTelegram(
      `[Akun Gatot SaaS Baru]\nNama: ${fullName}\nEmail: ${email}\nWA: ${whatsapp || "-"}\nPaket: ${plan} (Rp ${cfg.amountIdr.toLocaleString("id-ID")})\nCek & aktivasi di /admin`
    );

    const token = signSession({
      userId: user.id,
      email: user.email,
      fullName: user.full_name,
      plan: user.plan,
    });

    const res = NextResponse.json({
      ok: true,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        plan: user.plan,
        status: user.status,
        agentSecret: user.agent_secret,
        deviceLimit: user.device_limit,
      },
    });
    res.cookies.set(SESSION_COOKIE, token, getCookieOptions());
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Pendaftaran akun gagal.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
