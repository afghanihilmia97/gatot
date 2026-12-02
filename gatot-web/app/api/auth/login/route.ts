import { NextResponse } from "next/server";
import {
  COOKIE_NAME,
  createSessionCookieValue,
  verifyPasscode,
} from "@/lib/auth";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const passcode = typeof body?.passcode === "string" ? body.passcode : "";

  if (!verifyPasscode(passcode)) {
    return NextResponse.json(
      { ok: false, error: "Passcode tidak sesuai." },
      { status: 401 }
    );
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE_NAME, createSessionCookieValue(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
  return res;
}
