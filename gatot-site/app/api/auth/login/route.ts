import { NextResponse } from "next/server";
import {
  getCookieOptions,
  SESSION_COOKIE,
  signSession,
  verifyPassword,
} from "@/lib/saas-auth";
import { isSupabaseConfigured, sbFetch } from "@/lib/supabase";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const email = String(body?.email ?? "").trim().toLowerCase();
  const password = String(body?.password ?? "");

  if (!email || !password) {
    return NextResponse.json(
      { ok: false, error: "Email dan password wajib diisi." },
      { status: 400 }
    );
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Database akun SaaS belum dikonfigurasi." },
      { status: 503 }
    );
  }

  try {
    const rows = await sbFetch<
      Array<{
        id: string;
        email: string;
        full_name: string;
        password_hash: string;
        plan: "personal" | "power" | "team" | "self_hosted";
        status: string;
      }>
    >(
      `gatot_saas_users?select=id,email,full_name,password_hash,plan,status&email=eq.${encodeURIComponent(
        email
      )}&limit=1`
    );

    const user = rows?.[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      return NextResponse.json(
        { ok: false, error: "Email atau password salah." },
        { status: 401 }
      );
    }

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
      },
    });
    res.cookies.set(SESSION_COOKIE, token, getCookieOptions());
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal login.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
