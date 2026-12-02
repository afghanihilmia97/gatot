import { NextResponse } from "next/server";
import { isAuthenticated, isPasscodeRequired } from "@/lib/auth";

export async function GET() {
  const authenticated = await isAuthenticated();
  return NextResponse.json({
    authenticated,
    passcodeRequired: isPasscodeRequired(),
  });
}
