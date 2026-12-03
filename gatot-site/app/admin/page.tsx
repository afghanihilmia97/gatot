"use client";

import Link from "next/link";
import { useState } from "react";

interface TenantRow {
  id: string;
  email: string;
  full_name: string;
  whatsapp: string;
  plan: string;
  status: string;
  device_limit: number;
  created_at: string;
}

interface LeadRow {
  id: string;
  name: string;
  email: string;
  whatsapp: string;
  plan_interest: string;
  device_count: number;
  note: string;
  created_at: string;
}

export default function AdminPage() {
  const [passcode, setPasscode] = useState("");
  const [authed, setAuthed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [users, setUsers] = useState<TenantRow[]>([]);
  const [leads, setLeads] = useState<LeadRow[]>([]);

  async function loadAdminData(code = passcode) {
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/admin/tenants", {
        headers: { "x-admin-passcode": code },
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.error || "Gagal masuk panel admin.");
        return;
      }
      setUsers(data.users || []);
      setLeads(data.leads || []);
      setAuthed(true);
    } catch {
      setErr("Koneksi terputus.");
    } finally {
      setBusy(false);
    }
  }

  async function updateTenant(userId: string, patch: { plan?: string; status?: string }) {
    setMsg("");
    const res = await fetch("/api/admin/tenants", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "x-admin-passcode": passcode,
      },
      body: JSON.stringify({ userId, ...patch }),
    });
    if (res.ok) {
      setMsg("Status/paket pelanggan berhasil diperbarui.");
      loadAdminData(passcode);
    }
  }

  return (
    <>
      <header className="site-header">
        <div className="container header-inner">
          <Link href="/" className="brand">
            <span className="brand-mark" aria-hidden="true">
              GT
            </span>
            <span>Gatot SaaS Admin</span>
          </Link>
          <Link href="/" className="btn-secondary">
            Beranda
          </Link>
        </div>
      </header>

      <main className="container" style={{ padding: "36px 20px 72px" }}>
        {!authed ? (
          <div className="auth-wrap" style={{ minHeight: "55dvh" }}>
            <form
              className="auth-box form-card"
              onSubmit={(e) => {
                e.preventDefault();
                loadAdminData(passcode);
              }}
            >
              <span className="eyebrow">OWNER BACKOFFICE</span>
              <h1 className="h2" style={{ fontSize: "1.45rem" }}>
                Masuk Panel Admin SaaS
              </h1>
              <div className="field">
                <label htmlFor="admin-pass">Passcode Admin</label>
                <input
                  id="admin-pass"
                  type="password"
                  required
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                />
              </div>
              {err && (
                <div className="banner-err" role="alert">
                  {err}
                </div>
              )}
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? "Memeriksa..." : "Buka Backoffice"}
              </button>
            </form>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
              <div>
                <span className="eyebrow">OWNER BACKOFFICE</span>
                <h1 className="h2">Pelanggan SaaS &amp; Waitlist</h1>
              </div>
              <button type="button" className="btn-secondary" onClick={() => loadAdminData(passcode)}>
                Segarkan Data
              </button>
            </div>

            {msg && (
              <div className="banner-ok" role="status">
                {msg}
              </div>
            )}

            <section className="form-card">
              <h2 className="h3">Akun Pelanggan SaaS ({users.length})</h2>
              {users.length === 0 ? (
                <p style={{ margin: 0, color: "var(--ink-muted)" }}>Belum ada akun pelanggan terdaftar.</p>
              ) : (
                <div className="matrix-list" style={{ marginTop: 8 }}>
                  {users.map((u) => (
                    <div key={u.id} className="matrix-row">
                      <div>
                        <div className="matrix-name">{u.full_name}</div>
                        <div className="mono" style={{ fontSize: "0.8rem", color: "var(--ink-muted)" }}>
                          {u.email} {u.whatsapp ? `| WA ${u.whatsapp}` : ""}
                        </div>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                        <select
                          aria-label={`Paket ${u.email}`}
                          value={u.plan}
                          onChange={(e) => updateTenant(u.id, { plan: e.target.value })}
                          style={{ minHeight: 44, padding: "0 10px", background: "var(--bg)", color: "var(--ink)", border: "1px solid var(--line-strong)", borderRadius: 6 }}
                        >
                          <option value="personal">Personal (2 PC)</option>
                          <option value="power">Power (5 PC)</option>
                          <option value="team">Team (25 PC)</option>
                          <option value="self_hosted">Self-Hosted (50 PC)</option>
                        </select>
                        <select
                          aria-label={`Status ${u.email}`}
                          value={u.status}
                          onChange={(e) => updateTenant(u.id, { status: e.target.value })}
                          style={{ minHeight: 44, padding: "0 10px", background: "var(--bg)", color: "var(--ink)", border: "1px solid var(--line-strong)", borderRadius: 6 }}
                        >
                          <option value="early_access">Early Access</option>
                          <option value="active">Active (Lunas)</option>
                          <option value="suspended">Suspended</option>
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="form-card">
              <h2 className="h3">Daftar Waitlist / Leads ({leads.length})</h2>
              {leads.length === 0 ? (
                <p style={{ margin: 0, color: "var(--ink-muted)" }}>Belum ada pendaftar waitlist.</p>
              ) : (
                <div className="matrix-list" style={{ marginTop: 8 }}>
                  {leads.map((l) => (
                    <div key={l.id} className="matrix-row">
                      <div>
                        <div className="matrix-name">{l.name}</div>
                        <div className="mono" style={{ fontSize: "0.8rem", color: "var(--ink-muted)" }}>
                          {l.email} {l.whatsapp ? `| WA ${l.whatsapp}` : ""}
                        </div>
                      </div>
                      <div className="matrix-detail">
                        Paket: <strong>{l.plan_interest}</strong> ({l.device_count} laptop)
                        {l.note ? ` - ${l.note}` : ""}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </>
  );
}
