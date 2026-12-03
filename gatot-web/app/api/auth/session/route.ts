import { NextResponse } from "next/server";
import { getSessionRole, isPasscodeRequired } from "@/lib/auth";

export async function GET() {
  const role = await getSessionRole();
  return NextResponse.json({
    authenticated: role !== null,
    role: role ?? "viewer",
    passcodeRequired: isPasscodeRequired(),
  });
}
