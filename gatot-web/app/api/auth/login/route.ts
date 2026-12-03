import { NextResponse } from "next/server";
import {
  authenticatePasscode,
  COOKIE_NAME,
  createSessionCookieValue,
} from "@/lib/auth";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const passcode = typeof body?.passcode === "string" ? body.passcode : "";
  const role = authenticatePasscode(passcode);

  if (!role) {
    return NextResponse.json(
      { ok: false, error: "Passcode tidak sesuai." },
      { status: 401 }
    );
  }

  const res = NextResponse.json({ ok: true, role });
  res.cookies.set(COOKIE_NAME, createSessionCookieValue(role), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
  return res;
}
