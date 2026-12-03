import crypto from "node:crypto";

export type SaasPlan = "personal" | "power" | "team" | "self_hosted";

export interface SaasUserRecord {
  id: string;
  email: string;
  full_name: string;
  whatsapp: string;
  password_hash: string;
  plan: SaasPlan;
  status: string;
  agent_secret: string;
  device_limit: number;
  ai_quota_monthly: number;
  ai_used_month: number;
}

export const PLAN_LIMITS: Record<SaasPlan, { devices: number; aiQuota: number; amountIdr: number }> = {
  personal: { devices: 2, aiQuota: 200, amountIdr: 59000 },
  power: { devices: 5, aiQuota: 1000, amountIdr: 149000 },
  team: { devices: 25, aiQuota: 5000, amountIdr: 490000 },
  self_hosted: { devices: 50, aiQuota: 99999, amountIdr: 490000 },
};

function getSb() {
  const url = (
    process.env.SUPABASE_URL ??
    process.env.NEXT_PUBLIC_SUPABASE_URL ??
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  return { url, key };
}

async function saasFetch<T = unknown>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const { url, key } = getSb();
  if (!url || !key) {
    throw new Error("Supabase belum dikonfigurasi.");
  }
  const headers: Record<string, string> = {
    apikey: key,
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };
  if (!key.startsWith("sb_secret_")) {
    headers.Authorization = `Bearer ${key}`;
  }
  const res = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Supabase HTTP ${res.status}: ${text.slice(0, 180)}`);
  }
  return text ? (JSON.parse(text) as T) : (null as T);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, hex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(hex, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export async function findSaasUserByEmail(
  email: string
): Promise<SaasUserRecord | null> {
  const rows = await saasFetch<SaasUserRecord[]>(
    `gatot_saas_users?select=*&email=eq.${encodeURIComponent(
      email.trim().toLowerCase()
    )}&limit=1`
  );
  return rows?.[0] ?? null;
}

export async function findSaasUserBySecret(
  secret: string
): Promise<SaasUserRecord | null> {
  if (!secret || secret.length < 16) return null;
  const rows = await saasFetch<SaasUserRecord[]>(
    `gatot_saas_users?select=*&agent_secret=eq.${encodeURIComponent(
      secret.trim()
    )}&limit=1`
  );
  return rows?.[0] ?? null;
}

export async function getSaasUserById(
  id: string
): Promise<SaasUserRecord | null> {
  const rows = await saasFetch<SaasUserRecord[]>(
    `gatot_saas_users?select=*&id=eq.${encodeURIComponent(id)}&limit=1`
  );
  return rows?.[0] ?? null;
}

export async function createSaasUser(input: {
  email: string;
  fullName: string;
  whatsapp?: string;
  password: string;
  plan?: SaasPlan;
}): Promise<SaasUserRecord> {
  const plan: SaasPlan =
    input.plan && input.plan in PLAN_LIMITS ? input.plan : "power";
  const limits = PLAN_LIMITS[plan];
  const agentSecret = crypto.randomBytes(20).toString("hex");

  const rows = await saasFetch<SaasUserRecord[]>("gatot_saas_users", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      email: input.email.trim().toLowerCase(),
      full_name: input.fullName.trim(),
      whatsapp: (input.whatsapp ?? "").trim(),
      password_hash: hashPassword(input.password),
      plan,
      status: "early_access",
      agent_secret: agentSecret,
      device_limit: limits.devices,
      ai_quota_monthly: limits.aiQuota,
      ai_used_month: 0,
    }),
  });
  const created = rows?.[0];
  if (!created) throw new Error("Gagal membuat akun SaaS.");

  await saasFetch("gatot_invoices", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      user_id: created.id,
      plan,
      amount_idr: limits.amountIdr,
      status: "pending",
      note: "Pendaftaran awal SaaS",
    }),
  }).catch(() => {});

  return created;
}

export async function consumeAiQuota(
  userId: string | null
): Promise<{ allowed: boolean; used?: number; quota?: number; error?: string }> {
  if (!userId) return { allowed: true };
  try {
    const user = await getSaasUserById(userId);
    if (!user) return { allowed: true };
    const quota = Number(user.ai_quota_monthly ?? 200);
    const used = Number(user.ai_used_month ?? 0);
    if (used >= quota) {
      return {
        allowed: false,
        used,
        quota,
        error: `Kuota AI bulanan paket ${user.plan} kamu sudah penuh (${used}/${quota}). Upgrade paket di portal Gatot SaaS.`,
      };
    }
    await saasFetch(`gatot_saas_users?id=eq.${encodeURIComponent(userId)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ ai_used_month: used + 1 }),
    });
    return { allowed: true, used: used + 1, quota };
  } catch {
    return { allowed: true };
  }
}
