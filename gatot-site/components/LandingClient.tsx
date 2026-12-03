"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  buildWhatsAppUrl,
  CONSOLE_URL,
  COPY,
  PLANS,
  PREVIEW_SCENARIOS,
  SELF_HOSTED_PLAN,
  type Locale,
  type PlanId,
} from "@/lib/i18n";

export default function LandingClient() {
  const [locale, setLocale] = useState<Locale>("id");
  const [billing, setBilling] = useState<"monthly" | "yearly">("monthly");
  const [activePreview, setActivePreview] = useState(PREVIEW_SCENARIOS[0].id);
  const [loggedIn, setLoggedIn] = useState(false);

  // Waitlist form state
  const [leadName, setLeadName] = useState("");
  const [leadEmail, setLeadEmail] = useState("");
  const [leadWa, setLeadWa] = useState("");
  const [leadPlan, setLeadPlan] = useState<PlanId>("power");
  const [leadDevices, setLeadDevices] = useState(2);
  const [leadNote, setLeadNote] = useState("");
  const [leadBusy, setLeadBusy] = useState(false);
  const [leadOk, setLeadOk] = useState("");
  const [leadErr, setLeadErr] = useState("");

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.authenticated) setLoggedIn(true);
      })
      .catch(() => {});
  }, []);

  const t = COPY[locale];
  const scenario =
    PREVIEW_SCENARIOS.find((s) => s.id === activePreview) || PREVIEW_SCENARIOS[0];

  function orderWaLink(planLabel: string) {
    const msg =
      locale === "id"
        ? `Halo, saya tertarik order Gatot Remote Fleet paket ${planLabel}. Mohon info aktivasi & pembayarannya.`
        : `Hi, I would like to order Gatot Remote Fleet (${planLabel} plan). Please share activation and payment details.`;
    return buildWhatsAppUrl(msg);
  }

  async function submitWaitlist(e: React.FormEvent) {
    e.preventDefault();
    setLeadBusy(true);
    setLeadOk("");
    setLeadErr("");
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: leadName,
          email: leadEmail,
          whatsapp: leadWa,
          plan_interest: leadPlan,
          device_count: leadDevices,
          note: leadNote,
          locale,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLeadErr(data.error || "Gagal menyimpan data.");
        return;
      }
      setLeadOk(data.message);
      setLeadName("");
      setLeadEmail("");
      setLeadWa("");
      setLeadNote("");
    } catch {
      setLeadErr(
        locale === "id"
          ? "Koneksi ke server terputus. Coba lagi."
          : "Connection failed. Please try again."
      );
    } finally {
      setLeadBusy(false);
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
            <span>Gatot</span>
          </Link>

          <nav className="nav-links" aria-label="Navigasi utama">
            <a href="#capabilities">{t.nav.features}</a>
            <a href="#architecture">{t.nav.architecture}</a>
            <a href="#pricing">{t.nav.pricing}</a>
            <a href="#waitlist">{t.nav.waitlist}</a>
          </nav>

          <div className="header-actions">
            <div className="lang-toggle" role="group" aria-label="Pilih bahasa">
              <button
                type="button"
                className="lang-btn"
                aria-pressed={locale === "id"}
                onClick={() => setLocale("id")}
              >
                ID
              </button>
              <button
                type="button"
                className="lang-btn"
                aria-pressed={locale === "en"}
                onClick={() => setLocale("en")}
              >
                EN
              </button>
            </div>
            <Link
              href={loggedIn ? "/account" : "/auth"}
              className="btn-secondary"
            >
              {loggedIn ? t.nav.account : t.nav.auth}
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="hero-section">
          <div className="container hero-grid">
            <div>
              <span className="eyebrow">{t.hero.eyebrow}</span>
              <h1 className="h1">{t.hero.title}</h1>
              <p className="lead">{t.hero.desc}</p>

              <div className="hero-cta-row">
                <Link href="/auth?mode=signup&plan=power" className="btn-primary">
                  {t.hero.ctaSignup}
                </Link>
                <a
                  href={orderWaLink("Power User")}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary"
                >
                  {t.hero.ctaWa}
                </a>
                <a href="#waitlist" className="btn-ghost">
                  {t.hero.ctaWaitlist}
                </a>
              </div>

              <div className="hero-meta mono">{t.hero.meta}</div>
            </div>

            <div className="sim-shell" aria-label="Simulasi interaksi konsol Gatot">
              <div className="sim-bar">
                <span className="sim-status mono">
                  <span className="dot-live" aria-hidden="true" />
                  BIZDEV-LAPTOP (Win11)
                </span>
                <span className="mono" style={{ fontSize: "0.74rem", color: "var(--accent-text)" }}>
                  {scenario.badge}
                </span>
              </div>

              <div className="sim-tabs" role="tablist" aria-label="Pilih mode demo Gatot">
                {PREVIEW_SCENARIOS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    className="sim-tab"
                    aria-selected={activePreview === item.id}
                    onClick={() => setActivePreview(item.id)}
                  >
                    {item.tabLabel[locale]}
                  </button>
                ))}
              </div>

              <div className="sim-body">
                <div>
                  <div className="sim-label mono">{scenario.inputLabel[locale]}</div>
                  <div className="sim-prompt">{scenario.userInput[locale]}</div>
                </div>
                <div>
                  <div className="sim-label mono">Execution Trace</div>
                  <div className="sim-trace mono">
                    {scenario.trace[locale].map((line, idx) => (
                      <div key={idx}>{line}</div>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="sim-label mono">Gatot Response</div>
                  <div className="sim-reply">{scenario.reply[locale]}</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="capabilities" className="section-spacious">
          <div className="container">
            <div className="spotlight-grid">
              <div>
                <span className="eyebrow">{t.spotlight.eyebrow}</span>
                <h2 className="h2">{t.spotlight.title}</h2>
                <p className="lead">{t.spotlight.body}</p>
              </div>
              <div>
                <ul className="bullet-list">
                  {t.spotlight.points.map((pt, idx) => (
                    <li key={idx}>{pt}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="dual-split" style={{ marginTop: 44 }}>
              <article className="editorial-panel">
                <span className="eyebrow">LOCAL RAG</span>
                <h3 className="h3">{t.dual.brainTitle}</h3>
                <p>{t.dual.brainDesc}</p>
              </article>
              <article className="editorial-panel">
                <span className="eyebrow">TELEGRAM WEBHOOK</span>
                <h3 className="h3">{t.dual.tgTitle}</h3>
                <p>{t.dual.tgDesc}</p>
              </article>
            </div>
          </div>
        </section>

        <section className="section-tight">
          <div className="container">
            <span className="eyebrow">{t.matrix.eyebrow}</span>
            <h2 className="h2">{t.matrix.title}</h2>
            <div className="matrix-list">
              {t.matrix.items.map((item) => (
                <div key={item.name} className="matrix-row">
                  <div className="matrix-name">{item.name}</div>
                  <div className="matrix-detail">{item.detail}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="architecture" className="section-tight">
          <div className="container">
            <span className="eyebrow">{t.arch.eyebrow}</span>
            <h2 className="h2">{t.arch.title}</h2>
            <div className="arch-grid">
              {t.arch.steps.map((s) => (
                <div key={s.step} className="arch-card">
                  <div className="arch-num mono">STEP {s.step}</div>
                  <h3 className="h3">{s.title}</h3>
                  <p>{s.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="pricing" className="section-spacious">
          <div className="container">
            <div className="pricing-header">
              <div>
                <span className="eyebrow">{t.pricing.eyebrow}</span>
                <h2 className="h2">{t.pricing.title}</h2>
                <p className="lead">{t.pricing.subtitle}</p>
              </div>
              <div className="billing-toggle" role="group" aria-label="Pilih periode tagihan">
                <button
                  type="button"
                  className="billing-btn"
                  aria-pressed={billing === "monthly"}
                  onClick={() => setBilling("monthly")}
                >
                  {t.pricing.monthly}
                </button>
                <button
                  type="button"
                  className="billing-btn"
                  aria-pressed={billing === "yearly"}
                  onClick={() => setBilling("yearly")}
                >
                  {t.pricing.yearly}
                </button>
              </div>
            </div>

            <div className="pricing-grid">
              {PLANS.map((plan) => {
                const price =
                  locale === "id"
                    ? billing === "yearly"
                      ? plan.yearlyIdr
                      : plan.monthlyIdr
                    : billing === "yearly"
                    ? plan.yearlyUsd
                    : plan.monthlyUsd;
                return (
                  <article
                    key={plan.id}
                    className={`plan-card ${plan.highlight ? "highlighted" : ""}`}
                  >
                    <div>
                      {plan.highlightNote && (
                        <div className="plan-note mono">{plan.highlightNote[locale]}</div>
                      )}
                      <h3 className="h3" style={{ marginTop: plan.highlightNote ? 6 : 0 }}>
                        {plan.name}
                      </h3>
                      <div style={{ color: "var(--ink-muted)", fontSize: "0.88rem", marginTop: 4 }}>
                        {plan.tagline}
                      </div>
                    </div>

                    <div className="plan-price-row">
                      <span className="plan-price mono">{price}</span>
                      <span className="plan-unit">{plan.unitLabel[locale]}</span>
                    </div>

                    <ul className="plan-features">
                      {plan.features[locale].map((feat, idx) => (
                        <li key={idx}>{feat}</li>
                      ))}
                    </ul>

                    <div className="plan-actions">
                      <Link
                        href={`/auth?mode=signup&plan=${plan.id}`}
                        className={plan.highlight ? "btn-primary" : "btn-secondary"}
                      >
                        {t.pricing.ctaSignup}
                      </Link>
                      <a
                        href={orderWaLink(`${plan.name} (${price})`)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-ghost"
                      >
                        {t.pricing.ctaWa}
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="self-hosted-strip">
              <div>
                <span className="eyebrow">ONE-TIME LICENSE</span>
                <h3 className="h3">{SELF_HOSTED_PLAN.name[locale]}</h3>
                <p style={{ margin: "8px 0 12px", color: "var(--ink-muted)", fontSize: "0.92rem" }}>
                  {SELF_HOSTED_PLAN.billingNote[locale]}
                </p>
                <ul className="plan-features">
                  {SELF_HOSTED_PLAN.bullets[locale].map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 210 }}>
                <div className="plan-price mono">
                  {locale === "id" ? SELF_HOSTED_PLAN.priceIdr : SELF_HOSTED_PLAN.priceUsd}
                </div>
                <Link href="/auth?mode=signup&plan=self_hosted" className="btn-primary">
                  {t.pricing.ctaSignup}
                </Link>
                <a
                  href={orderWaLink(SELF_HOSTED_PLAN.name[locale])}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary"
                >
                  {t.pricing.ctaWa}
                </a>
              </div>
            </div>
          </div>
        </section>

        <section id="waitlist" className="section-spacious">
          <div className="container">
            <span className="eyebrow">{t.waitlist.eyebrow}</span>
            <h2 className="h2">{t.waitlist.title}</h2>
            <p className="lead" style={{ marginBottom: 32 }}>
              {t.waitlist.desc}
            </p>

            <div className="waitlist-grid">
              <form className="form-card" onSubmit={submitWaitlist}>
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="lead-name">{t.waitlist.nameLabel}</label>
                    <input
                      id="lead-name"
                      type="text"
                      required
                      value={leadName}
                      onChange={(e) => setLeadName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="lead-email">{t.waitlist.emailLabel}</label>
                    <input
                      id="lead-email"
                      type="email"
                      required
                      value={leadEmail}
                      onChange={(e) => setLeadEmail(e.target.value)}
                    />
                  </div>
                </div>

                <div className="field-row">
                  <div className="field">
                    <label htmlFor="lead-wa">{t.waitlist.waLabel}</label>
                    <input
                      id="lead-wa"
                      type="tel"
                      placeholder="08xxxxxxxxxx"
                      value={leadWa}
                      onChange={(e) => setLeadWa(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="lead-plan">{t.waitlist.planLabel}</label>
                    <select
                      id="lead-plan"
                      value={leadPlan}
                      onChange={(e) => setLeadPlan(e.target.value as PlanId)}
                    >
                      <option value="personal">Personal</option>
                      <option value="power">Power User</option>
                      <option value="team">Team / Office</option>
                      <option value="self_hosted">Self-Hosted (BYOK)</option>
                    </select>
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="lead-devices">{t.waitlist.devicesLabel}</label>
                  <input
                    id="lead-devices"
                    type="number"
                    min={1}
                    max={500}
                    value={leadDevices}
                    onChange={(e) => setLeadDevices(Number(e.target.value))}
                  />
                </div>

                <div className="field">
                  <label htmlFor="lead-note">{t.waitlist.noteLabel}</label>
                  <textarea
                    id="lead-note"
                    value={leadNote}
                    onChange={(e) => setLeadNote(e.target.value)}
                  />
                </div>

                {leadOk && (
                  <div className="banner-ok" role="status">
                    {leadOk}
                  </div>
                )}
                {leadErr && (
                  <div className="banner-err" role="alert">
                    {leadErr}
                  </div>
                )}

                <button type="submit" className="btn-primary" disabled={leadBusy}>
                  {leadBusy ? t.waitlist.submitting : t.waitlist.submit}
                </button>
              </form>

              <aside className="form-card">
                <span className="eyebrow">DIRECT ACTIVATION</span>
                <h3 className="h3">{t.waitlist.waCardTitle}</h3>
                <p style={{ margin: 0, color: "var(--ink-muted)", fontSize: "0.94rem" }}>
                  {t.waitlist.waCardDesc}
                </p>
                <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 8 }}>
                  <a
                    href={orderWaLink(leadPlan)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-primary"
                  >
                    {t.waitlist.waCardBtn}
                  </a>
                  <Link href={`/auth?mode=signup&plan=${leadPlan}`} className="btn-secondary">
                    {t.hero.ctaSignup}
                  </Link>
                  <a
                    href={CONSOLE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-ghost"
                  >
                    {t.waitlist.consoleBtn}
                  </a>
                </div>
              </aside>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <div>{t.footer.note}</div>
          <div className="footer-links">
            <Link href="/auth">{t.footer.auth}</Link>
            <a href={CONSOLE_URL} target="_blank" rel="noopener noreferrer">
              {t.footer.console}
            </a>
            <Link href="/privacy">{t.footer.privacy}</Link>
            <Link href="/terms">{t.footer.terms}</Link>
          </div>
        </div>
      </footer>
    </>
  );
}
