import { NextResponse } from "next/server";
import { getSessionContext, isPasscodeRequired } from "@/lib/auth";

export async function GET() {
  const ctx = await getSessionContext();
  return NextResponse.json({
    authenticated: ctx.authenticated,
    role: ctx.role ?? "viewer",
    passcodeRequired: isPasscodeRequired(),
    user: ctx.userId
      ? {
          id: ctx.userId,
          email: ctx.email,
          fullName: ctx.fullName,
          plan: ctx.plan,
          deviceLimit: ctx.deviceLimit,
          agentSecret: ctx.agentSecret,
        }
      : null,
  });
}
