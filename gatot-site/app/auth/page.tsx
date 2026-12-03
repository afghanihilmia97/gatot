"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import type { PlanId } from "@/lib/i18n";

function AuthFormInner() {
  const router = useRouter();
  const params = useSearchParams();
  const initialMode = params.get("mode") === "login" ? "login" : "signup";
  const initialPlan = (params.get("plan") as PlanId) || "power";

  const [mode, setMode] = useState<"signup" | "login">(initialMode);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [password, setPassword] = useState("");
  const [plan, setPlan] = useState<PlanId>(
    ["personal", "power", "team", "self_hosted"].includes(initialPlan)
      ? initialPlan
      : "power"
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.authenticated) router.replace("/account");
      })
      .catch(() => {});
  }, [router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const endpoint = mode === "signup" ? "/api/auth/signup" : "/api/auth/login";
      const payload =
        mode === "signup"
          ? { fullName, email, whatsapp, password, plan }
          : { email, password };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.error || "Permintaan gagal.");
        return;
      }
      router.push("/account");
    } catch {
      setErr("Gagal menghubungi server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-box form-card">
      <div className="tab-strip" role="tablist" aria-label="Pilih masuk atau daftar">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "signup"}
          onClick={() => {
            setMode("signup");
            setErr("");
          }}
        >
          Daftar Akun SaaS
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "login"}
          onClick={() => {
            setMode("login");
            setErr("");
          }}
        >
          Masuk (Login)
        </button>
      </div>

      <h1 className="h2" style={{ fontSize: "1.45rem" }}>
        {mode === "signup" ? "Buat Akun Gatot SaaS" : "Masuk ke Portal Akun"}
      </h1>

      <form className="field" style={{ gap: 14 }} onSubmit={handleSubmit}>
        {mode === "signup" && (
          <div className="field">
            <label htmlFor="auth-name">Nama Lengkap</label>
            <input
              id="auth-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </div>
        )}

        <div className="field">
          <label htmlFor="auth-email">Email</label>
          <input
            id="auth-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        {mode === "signup" && (
          <>
            <div className="field">
              <label htmlFor="auth-wa">Nomor WhatsApp (Opsional)</label>
              <input
                id="auth-wa"
                type="tel"
                placeholder="08xxxxxxxxxx"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="auth-plan">Pilihan Paket</label>
              <select
                id="auth-plan"
                value={plan}
                onChange={(e) => setPlan(e.target.value as PlanId)}
              >
                <option value="personal">Personal (Rp 59.000/bln | $9/mo)</option>
                <option value="power">Power User (Rp 149.000/bln | $25/mo)</option>
                <option value="team">Team / Office (Rp 490.000/bln | $79/mo)</option>
                <option value="self_hosted">Self-Hosted BYOK (Rp 490.000 / $49 sekali bayar)</option>
              </select>
            </div>
          </>
        )}

        <div className="field">
          <label htmlFor="auth-pass">Password</label>
          <input
            id="auth-pass"
            type="password"
            required
            minLength={8}
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            placeholder="Minimal 8 karakter"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        {err && (
          <div className="banner-err" role="alert">
            {err}
          </div>
        )}

        <button type="submit" className="btn-primary" disabled={busy}>
          {busy
            ? "Memproses..."
            : mode === "signup"
            ? "Buat Akun Sekarang"
            : "Masuk"}
        </button>
      </form>
    </div>
  );
}

export default function AuthPage() {
  return (
    <>
      <header className="site-header">
        <div className="container header-inner">
          <Link href="/" className="brand">
            <span className="brand-mark" aria-hidden="true">
              GT
            </span>
            <span>Gatot</span>
          </Link>
          <Link href="/" className="btn-secondary">
            Kembali ke Beranda
          </Link>
        </div>
      </header>
      <main className="auth-wrap">
        <Suspense fallback={<div className="form-card">Memuat formulir...</div>}>
          <AuthFormInner />
        </Suspense>
      </main>
    </>
  );
}
