import crypto from "node:crypto";
import { cookies } from "next/headers";

const COOKIE_NAME = "gatot_session";

function getPasscode(): string {
  return (process.env.GATOT_WEB_PASSCODE ?? "").trim();
}

function getSigningSecret(): string {
  return (
    (process.env.GATOT_BRIDGE_SECRET ?? "").trim() ||
    getPasscode() ||
    "gatot-local-dev-secret"
  );
}

function signToken(payload: string): string {
  return crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("hex");
}

export function isPasscodeRequired(): boolean {
  return getPasscode().length > 0;
}

export function verifyPasscode(candidate: string): boolean {
  const expected = getPasscode();
  if (!expected) return true;
  const a = Buffer.from(candidate.trim(), "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createSessionCookieValue(): string {
  const payload = `gatot:${Date.now()}`;
  const sig = signToken(payload);
  return `${payload}.${sig}`;
}

export async function isAuthenticated(): Promise<boolean> {
  if (!isPasscodeRequired()) return true;
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value ?? "";
  const dotIdx = token.lastIndexOf(".");
  if (dotIdx <= 0) return false;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expectedSig = signToken(payload);
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export { COOKIE_NAME };
