import crypto from "node:crypto";
import { cookies } from "next/headers";

const COOKIE_NAME = "gatot_session";
export type SessionRole = "admin" | "viewer";

function getAdminPasscode(): string {
  return (process.env.GATOT_WEB_PASSCODE ?? "").trim();
}

function getViewerPasscode(): string {
  return (process.env.GATOT_VIEWER_PASSCODE ?? "").trim();
}

function getSigningSecret(): string {
  return (
    (process.env.GATOT_BRIDGE_SECRET ?? "").trim() ||
    getAdminPasscode() ||
    "gatot-local-dev-secret"
  );
}

function signToken(payload: string): string {
  return crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("hex");
}

function safeEq(aStr: string, bStr: string): boolean {
  const a = Buffer.from(aStr, "utf8");
  const b = Buffer.from(bStr, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isPasscodeRequired(): boolean {
  return getAdminPasscode().length > 0;
}

export function authenticatePasscode(candidate: string): SessionRole | null {
  const clean = candidate.trim();
  const admin = getAdminPasscode();
  const viewer = getViewerPasscode();
  if (!admin) return "admin";
  if (safeEq(clean, admin)) return "admin";
  if (viewer && safeEq(clean, viewer)) return "viewer";
  return null;
}

export function verifyPasscode(candidate: string): boolean {
  return authenticatePasscode(candidate) !== null;
}

export function createSessionCookieValue(role: SessionRole = "admin"): string {
  const payload = `gatot:${role}:${Date.now()}`;
  const sig = signToken(payload);
  return `${payload}.${sig}`;
}

export async function getSessionRole(): Promise<SessionRole | null> {
  if (!isPasscodeRequired()) return "admin";
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value ?? "";
  const dotIdx = token.lastIndexOf(".");
  if (dotIdx <= 0) return null;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!safeEq(sig, signToken(payload))) return null;
  const parts = payload.split(":");
  if (parts.length >= 3 && (parts[1] === "admin" || parts[1] === "viewer")) {
    return parts[1];
  }
  return "admin";
}

export async function isAuthenticated(): Promise<boolean> {
  return (await getSessionRole()) !== null;
}

export async function isAdmin(): Promise<boolean> {
  return (await getSessionRole()) === "admin";
}

export { COOKIE_NAME };
