import { NextResponse } from "next/server";
import { getSaasSession } from "@/lib/saas-auth";
import { isSupabaseConfigured, sbFetch } from "@/lib/supabase";

export async function GET() {
  const session = await getSaasSession();
  if (!session) {
    return NextResponse.json({ authenticated: false, user: null });
  }

  let status = "early_access";
  let whatsapp = "";
  let createdAt = "";
  let plan: string = session.plan;
  let agentSecret = "";
  let deviceLimit = 2;
  let aiQuota = 200;
  let aiUsed = 0;
  let deviceCount = 0;

  if (isSupabaseConfigured()) {
    try {
      const [rows, devices] = await Promise.all([
        sbFetch<
          Array<{
            status: string;
            whatsapp: string;
            created_at: string;
            plan: string;
            agent_secret: string;
            device_limit: number;
            ai_quota_monthly: number;
            ai_used_month: number;
          }>
        >(
          `gatot_saas_users?select=status,whatsapp,created_at,plan,agent_secret,device_limit,ai_quota_monthly,ai_used_month&id=eq.${encodeURIComponent(
            session.userId
          )}&limit=1`
        ),
        sbFetch<Array<{ id: string }>>(
          `gatot_devices?select=id&owner_id=eq.${encodeURIComponent(
            session.userId
          )}&revoked=eq.false`
        ).catch(() => []),
      ]);
      if (rows?.[0]) {
        status = rows[0].status;
        whatsapp = rows[0].whatsapp;
        createdAt = rows[0].created_at;
        plan = rows[0].plan;
        agentSecret = rows[0].agent_secret || "";
        deviceLimit = Number(rows[0].device_limit ?? 2);
        aiQuota = Number(rows[0].ai_quota_monthly ?? 200);
        aiUsed = Number(rows[0].ai_used_month ?? 0);
      }
      deviceCount = Array.isArray(devices) ? devices.length : 0;
    } catch {
      // fall back to signed session fields
    }
  }

  return NextResponse.json({
    authenticated: true,
    user: {
      id: session.userId,
      email: session.email,
      fullName: session.fullName,
      plan,
      status,
      whatsapp,
      createdAt,
      agentSecret,
      deviceLimit,
      deviceCount,
      aiQuota,
      aiUsed,
    },
  });
}
