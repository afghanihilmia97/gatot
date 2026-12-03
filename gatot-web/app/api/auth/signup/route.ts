import { NextResponse } from "next/server";
import { COOKIE_NAME, createSessionCookieValue } from "@/lib/auth";
import { createSaasUser, findSaasUserByEmail, type SaasPlan } from "@/lib/saas";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const fullName = String(body?.fullName ?? "").trim();
  const email = String(body?.email ?? "").trim().toLowerCase();
  const whatsapp = String(body?.whatsapp ?? "").trim();
  const password = String(body?.password ?? "");
  const plan = String(body?.plan ?? "personal").trim() as SaasPlan;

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

  try {
    const existing = await findSaasUserByEmail(email);
    if (existing) {
      return NextResponse.json(
        { ok: false, error: "Email sudah terdaftar. Silakan masuk (Login)." },
        { status: 409 }
      );
    }

    const user = await createSaasUser({ fullName, email, whatsapp, password, plan });
    const res = NextResponse.json({
      ok: true,
      role: "admin",
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        plan: user.plan,
        deviceLimit: user.device_limit,
        agentSecret: user.agent_secret,
      },
    });
    res.cookies.set(
      COOKIE_NAME,
      createSessionCookieValue("admin", {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        plan: user.plan,
        deviceLimit: user.device_limit,
        agentSecret: user.agent_secret,
      }),
      {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 14,
      }
    );
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal mendaftar akun.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
