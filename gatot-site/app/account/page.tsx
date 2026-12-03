"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { buildWhatsAppUrl, CONSOLE_URL } from "@/lib/i18n";

interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  plan: string;
  status: string;
  whatsapp?: string;
  agentSecret?: string;
  deviceLimit?: number;
  deviceCount?: number;
  aiQuota?: number;
  aiUsed?: number;
}

const PLAN_LABELS: Record<string, string> = {
  personal: "Personal (maks 2 Laptop)",
  power: "Power User (maks 5 Laptop + Computer-Use & Second Brain)",
  team: "Team / Office (maks 25 Laptop + Viewer Role)",
  self_hosted: "Self-Hosted License (BYOK)",
};

export default function AccountPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.authenticated || !d.user) {
          router.replace("/auth?mode=login");
          return;
        }
        setUser(d.user);
      })
      .catch(() => router.replace("/auth?mode=login"))
      .finally(() => setLoading(false));
  }, [router]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.push("/");
  }

  function downloadAgentConfig() {
    if (!user?.agentSecret) return;
    const cfg = {
      server_url: CONSOLE_URL,
      fleet_secret: user.agentSecret,
      device_name: "LAPTOP-UTAMA",
    };
    const blob = new Blob([JSON.stringify(cfg, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "gatot_agent.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function copySecret() {
    if (!user?.agentSecret) return;
    navigator.clipboard.writeText(user.agentSecret).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  if (loading || !user) {
    return (
      <main className="auth-wrap">
        <div className="form-card">Memuat portal akun Gatot...</div>
      </main>
    );
  }

  const planLabel = PLAN_LABELS[user.plan] || user.plan;
  const waActivationUrl = buildWhatsAppUrl(
    `Halo, saya sudah daftar akun Gatot SaaS dengan email ${user.email} untuk paket ${planLabel}. Mohon dibantu aktivasi pembayaran & paketnya.`
  );

  return (
    <>
      <header className="site-header">
        <div className="container header-inner">
          <Link href="/" className="brand">
            <span className="brand-mark" aria-hidden="true">
              GT
            </span>
            <span>Gatot SaaS Portal</span>
          </Link>
          <div className="header-actions">
            <a
              href={CONSOLE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary"
            >
              Buka Remote Console
            </a>
            <button type="button" className="btn-secondary" onClick={logout}>
              Keluar
            </button>
          </div>
        </div>
      </header>

      <main className="container">
        <div style={{ paddingTop: 36 }}>
          <span className="eyebrow">PORTAL AKUN SAAS</span>
          <h1 className="h2">Halo, {user.fullName}</h1>
          <p className="lead" style={{ marginTop: 8 }}>
            Akun kamu sudah punya token agen privat sendiri. Login di Remote Console menggunakan email &amp; password yang sama untuk langsung mengendalikan laptop kamu.
          </p>
        </div>

        <div className="account-grid">
          <section className="form-card">
            <span className="eyebrow">STATUS PAKET &amp; KUOTA</span>
            <h2 className="h3">{planLabel}</h2>
            <div className="mono" style={{ fontSize: "0.86rem", color: "var(--ink-muted)" }}>
              Email: {user.email}
              <br />
              Status Akun: {user.status}
              <br />
              Laptop Terdaftar: {user.deviceCount ?? 0} / {user.deviceLimit ?? 2}
              <br />
              Kuota AI Bulanan: {user.aiUsed ?? 0} / {user.aiQuota ?? 200}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 8 }}>
              <a
                href={waActivationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary"
              >
                Aktivasi / Upgrade via WhatsApp
              </a>
              <a
                href={CONSOLE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary"
              >
                Masuk Remote Console
              </a>
            </div>
          </section>

          <section className="form-card">
            <span className="eyebrow">PAIRING LAPTOP WINDOWS</span>
            <h2 className="h3">Token Privat GatotAgent.exe</h2>
            <p style={{ margin: 0, color: "var(--ink-muted)", fontSize: "0.92rem" }}>
              Unduh file <code className="mono">gatot_agent.json</code> di bawah ini, taruh satu folder dengan <code className="mono">GatotAgent.exe</code>, lalu klik 2x untuk menghubungkan laptop ke akun kamu.
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button
                type="button"
                className="btn-primary"
                disabled={!user.agentSecret}
                onClick={downloadAgentConfig}
              >
                Unduh gatot_agent.json
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={!user.agentSecret}
                onClick={copySecret}
              >
                {copied ? "Token Disalin" : "Salin Agent Secret"}
              </button>
            </div>
            <pre className="code-block mono">
{`{
  "server_url": "${CONSOLE_URL}",
  "fleet_secret": "${user.agentSecret || "<login ulang untuk refresh token>"}",
  "device_name": "LAPTOP-UTAMA"
}`}
            </pre>
          </section>
        </div>
      </main>
    </>
  );
}
