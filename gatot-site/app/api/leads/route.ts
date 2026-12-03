import { NextResponse } from "next/server";
import { isSupabaseConfigured, notifyOwnerTelegram, sbFetch } from "@/lib/supabase";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const name = String(body?.name ?? "").trim();
  const email = String(body?.email ?? "").trim().toLowerCase();
  const whatsapp = String(body?.whatsapp ?? "").trim();
  const planInterest = String(body?.plan_interest ?? "power").trim();
  const deviceCount = Math.max(1, Math.min(Number(body?.device_count ?? 1) || 1, 500));
  const note = String(body?.note ?? "").trim().slice(0, 600);
  const locale = body?.locale === "en" ? "en" : "id";

  if (!name || !email || !email.includes("@")) {
    return NextResponse.json(
      {
        ok: false,
        error:
          locale === "en"
            ? "Please enter a valid name and email address."
            : "Nama dan alamat email yang valid wajib diisi.",
      },
      { status: 400 }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error:
          locale === "en"
            ? "Database is not configured on this server yet."
            : "Database belum dikonfigurasi di server ini.",
      },
      { status: 503 }
    );
  }

  try {
    await sbFetch("gatot_leads", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        name,
        email,
        whatsapp,
        plan_interest: planInterest,
        device_count: deviceCount,
        note,
        locale,
      }),
    });

    await notifyOwnerTelegram(
      `[Gatot Waitlist Baru]\nNama: ${name}\nEmail: ${email}\nWA: ${whatsapp || "-"}\nPaket: ${planInterest} (${deviceCount} laptop)\nCatatan: ${note || "-"}`
    );

    return NextResponse.json({
      ok: true,
      message:
        locale === "en"
          ? "You are on the Gatot Early Access list. We will reach out shortly."
          : "Kamu sudah terdaftar di Early Access Gatot. Kami akan segera menghubungi kamu.",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to save lead.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
