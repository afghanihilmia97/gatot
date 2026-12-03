import Link from "next/link";

export default function TermsPage() {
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
        <span className="eyebrow">LEGAL / TERMS</span>
        <h1 className="h2">Syarat &amp; Ketentuan (Terms of Service)</h1>
        <p className="lead">
          Ketentuan penggunaan layanan Gatot Remote Fleet (SaaS maupun Lisensi Self-Hosted).
        </p>

        <div className="form-card" style={{ marginTop: 28 }}>
          <h2 className="h3">1. Penggunaan yang Sah</h2>
          <p style={{ margin: 0, color: "var(--ink-muted)" }}>
            Kamu hanya diperbolehkan memasang GatotAgent.exe pada komputer Windows milik sendiri atau perangkat organisasi yang telah memberikan izin tertulis. Penggunaan untuk akses tanpa izin dilarang keras.
          </p>

          <h2 className="h3">2. Pengamanan Aksi Otonom</h2>
          <p style={{ margin: 0, color: "var(--ink-muted)" }}>
            Fitur Computer-Use Agent dilengkapi pembatasan langkah dan filter terhadap aksi destruktif, namun pengguna tetap bertanggung jawab meninjau hasil perintah yang dijalankan pada perangkatnya.
          </p>

          <h2 className="h3">3. Lisensi &amp; Pembayaran</h2>
          <p style={{ margin: 0, color: "var(--ink-muted)" }}>
            Langganan SaaS dapat dihentikan kapan saja sebelum periode tagihan berikutnya. Lisensi Self-Hosted (BYOK) bersifat sekali bayar untuk penggunaan sesuai ketentuan paket yang dipilih.
          </p>
        </div>
      </main>
    </>
  );
}
