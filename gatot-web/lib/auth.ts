import crypto from "node:crypto";
import { cookies } from "next/headers";

const COOKIE_NAME = "gatot_session";
export type SessionRole = "admin" | "viewer";

export interface SessionContext {
  authenticated: boolean;
  role: SessionRole | null;
  userId: string | null;
  email: string | null;
  fullName: string | null;
  plan: string | null;
  deviceLimit: number | null;
  agentSecret: string | null;
}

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

export function createSessionCookieValue(
  role: SessionRole = "admin",
  saasUser?: {
    id: string;
    email: string;
    fullName: string;
    plan: string;
    deviceLimit: number;
    agentSecret: string;
  }
): string {
  if (saasUser) {
    const body = Buffer.from(
      JSON.stringify({
        v: 2,
        role,
        userId: saasUser.id,
        email: saasUser.email,
        fullName: saasUser.fullName,
        plan: saasUser.plan,
        deviceLimit: saasUser.deviceLimit,
        agentSecret: saasUser.agentSecret,
        iat: Date.now(),
      }),
      "utf8"
    ).toString("base64url");
    return `v2:${body}.${signToken(`v2:${body}`)}`;
  }
  const payload = `gatot:${role}:${Date.now()}`;
  const sig = signToken(payload);
  return `${payload}.${sig}`;
}

export async function getSessionContext(): Promise<SessionContext> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value ?? "";
  const dotIdx = token.lastIndexOf(".");
  if (dotIdx > 0) {
    const payload = token.slice(0, dotIdx);
    const sig = token.slice(dotIdx + 1);
    if (safeEq(sig, signToken(payload))) {
      if (payload.startsWith("v2:")) {
        try {
          const parsed = JSON.parse(
            Buffer.from(payload.slice(3), "base64url").toString("utf8")
          ) as {
            role?: SessionRole;
            userId?: string;
            email?: string;
            fullName?: string;
            plan?: string;
            deviceLimit?: number;
            agentSecret?: string;
          };
          return {
            authenticated: true,
            role: parsed.role === "viewer" ? "viewer" : "admin",
            userId: parsed.userId ?? null,
            email: parsed.email ?? null,
            fullName: parsed.fullName ?? null,
            plan: parsed.plan ?? null,
            deviceLimit: parsed.deviceLimit ?? null,
            agentSecret: parsed.agentSecret ?? null,
          };
        } catch {
          // fall through
        }
      } else {
        const parts = payload.split(":");
        const role: SessionRole =
          parts.length >= 3 && parts[1] === "viewer" ? "viewer" : "admin";
        return {
          authenticated: true,
          role,
          userId: null,
          email: null,
          fullName: null,
          plan: "owner",
          deviceLimit: 999,
          agentSecret: null,
        };
      }
    }
  }

  if (!isPasscodeRequired()) {
    return {
      authenticated: true,
      role: "admin",
      userId: null,
      email: null,
      fullName: null,
      plan: "owner",
      deviceLimit: 999,
      agentSecret: null,
    };
  }

  return {
    authenticated: false,
    role: null,
    userId: null,
    email: null,
    fullName: null,
    plan: null,
    deviceLimit: null,
    agentSecret: null,
  };
}

export async function getSessionRole(): Promise<SessionRole | null> {
  const ctx = await getSessionContext();
  return ctx.authenticated ? ctx.role : null;
}

export async function isAuthenticated(): Promise<boolean> {
  return (await getSessionContext()).authenticated;
}

export async function isAdmin(): Promise<boolean> {
  return (await getSessionRole()) === "admin";
}

export { COOKIE_NAME };
