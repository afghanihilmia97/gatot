import { NextResponse } from "next/server";
import {
  authenticatePasscode,
  COOKIE_NAME,
  createSessionCookieValue,
} from "@/lib/auth";
import { findSaasUserByEmail, verifyPassword } from "@/lib/saas";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";

  if (email && password) {
    try {
      const user = await findSaasUserByEmail(email);
      if (!user || !verifyPassword(password, user.password_hash)) {
        return NextResponse.json(
          { ok: false, error: "Email atau password tidak sesuai." },
          { status: 401 }
        );
      }
      if (user.status === "suspended") {
        return NextResponse.json(
          { ok: false, error: "Akun ini sedang dinonaktifkan. Hubungi admin." },
          { status: 403 }
        );
      }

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
    } catch {
      return NextResponse.json(
        { ok: false, error: "Gagal memverifikasi akun SaaS." },
        { status: 500 }
      );
    }
  }

  const passcode = typeof body?.passcode === "string" ? body.passcode : "";
  const role = authenticatePasscode(passcode);

  if (!role) {
    return NextResponse.json(
      { ok: false, error: "Passcode tidak sesuai." },
      { status: 401 }
    );
  }

  const res = NextResponse.json({ ok: true, role, user: null });
  res.cookies.set(COOKIE_NAME, createSessionCookieValue(role), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
  return res;
}
