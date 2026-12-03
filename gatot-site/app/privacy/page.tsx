import Link from "next/link";

export default function PrivacyPage() {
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
            Kembali
          </Link>
        </div>
      </header>
      <main className="container" style={{ padding: "48px 20px 80px", maxWidth: 820 }}>
        <span className="eyebrow">LEGAL / PRIVACY</span>
        <h1 className="h2">Kebijakan Privasi (Privacy Policy)</h1>
        <p className="lead">
          Gatot Remote Fleet dirancang dengan prinsip kendali penuh di tangan pemilik perangkat.
        </p>

        <div className="form-card" style={{ marginTop: 28 }}>
          <h2 className="h3">1. Data yang Kami Simpan</h2>
          <p style={{ margin: 0, color: "var(--ink-muted)" }}>
            Untuk pendaftaran Early Access dan akun SaaS, kami menyimpan nama, email, nomor WhatsApp opsional, pilihan paket, dan hash password (scrypt dengan salt acak). Kami tidak pernah menyimpan password dalam bentuk teks biasa.
          </p>

          <h2 className="h3">2. Telemetri &amp; File Laptop</h2>
          <p style={{ margin: 0, color: "var(--ink-muted)" }}>
            GatotAgent.exe hanya mengambil tangkapan layar, kamera, lokasi, atau potongan dokumen lokal saat diperintahkan langsung oleh pemilik akun yang terautentikasi. Kamu bisa menjeda seluruh akses remote kapan saja melalui tombol Mode Privasi di System Tray Windows.
          </p>

          <h2 className="h3">3. Hak Penghapusan Data</h2>
          <p style={{ margin: 0, color: "var(--ink-muted)" }}>
            Kamu dapat meminta penghapusan akun, data waitlist, atau log audit kapan saja melalui kontak WhatsApp resmi yang tertera di halaman utama.
          </p>
        </div>
      </main>
    </>
  );
}
