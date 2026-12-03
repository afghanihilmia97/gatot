export type Locale = "id" | "en";
export type PlanId = "personal" | "power" | "team" | "self_hosted";

export const WHATSAPP_NUMBER = (
  process.env.NEXT_PUBLIC_WHATSAPP_NUMBER ?? "6289667922536"
).replace(/\D/g, "");

export const CONSOLE_URL =
  process.env.NEXT_PUBLIC_CONSOLE_URL ?? "https://gatot-web.vercel.app";

export function buildWhatsAppUrl(message: string): string {
  const num = WHATSAPP_NUMBER || "6289667922536";
  return `https://wa.me/${num}?text=${encodeURIComponent(message)}`;
}

export interface PlanSpec {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyIdr: string;
  yearlyIdr: string;
  monthlyUsd: string;
  yearlyUsd: string;
  unitLabel: { id: string; en: string };
  highlight?: boolean;
  highlightNote?: { id: string; en: string };
  features: { id: string[]; en: string[] };
}

export const PLANS: PlanSpec[] = [
  {
    id: "personal",
    name: "Personal",
    tagline: "1-2 laptop Windows pribadi",
    monthlyIdr: "Rp 59.000",
    yearlyIdr: "Rp 49.000",
    monthlyUsd: "$9",
    yearlyUsd: "$7",
    unitLabel: { id: "/ bulan", en: "/ month" },
    features: {
      id: [
        "Hingga 2 laptop Windows (GatotAgent.exe)",
        "Mode Telepon Hands-Free & chat perintah AI",
        "Screenshot, rekam layar WebP, kamera, & lokasi Wi-Fi",
        "Remote click, keyboard, media, dan file manager",
        "Bot Telegram 2 arah (/status, /screen, /lock)",
      ],
      en: [
        "Up to 2 Windows laptops (GatotAgent.exe)",
        "Hands-Free Voice Call mode & AI command chat",
        "Screen capture, WebP recording, camera, & Wi-Fi location",
        "Remote click, keyboard, media controls, and file manager",
        "Two-way Telegram bot (/status, /screen, /lock)",
      ],
    },
  },
  {
    id: "power",
    name: "Power User",
    tagline: "Operator multi-laptop + AI otonom",
    monthlyIdr: "Rp 149.000",
    yearlyIdr: "Rp 119.000",
    monthlyUsd: "$25",
    yearlyUsd: "$19",
    unitLabel: { id: "/ bulan", en: "/ month" },
    highlight: true,
    highlightNote: {
      id: "Termasuk Computer-Use & Second Brain",
      en: "Includes Computer-Use & Second Brain",
    },
    features: {
      id: [
        "Hingga 5 laptop Windows dalam satu konsol",
        "Autonomous Computer-Use Agent (Vision click/type loop)",
        "Private Second Brain RAG untuk PDF, DOCX, TXT, CSV lokal",
        "AI Watchdog proses/idle + Smart Automation Rules (IFTTT)",
        "Transfer clipboard & file langsung antar laptop",
        "Offline Command Queue & AI Daily Briefing",
      ],
      en: [
        "Up to 5 Windows laptops in one console",
        "Autonomous Computer-Use Agent (Vision click/type loop)",
        "Private Second Brain RAG over local PDF, DOCX, TXT, CSV",
        "AI process/idle Watchdog + Smart Automation Rules (IFTTT)",
        "Direct cross-laptop clipboard & file transfer",
        "Offline Command Queue & AI Daily Briefing",
      ],
    },
  },
  {
    id: "team",
    name: "Team / Office",
    tagline: "Manajemen armada kantor & lab",
    monthlyIdr: "Rp 490.000",
    yearlyIdr: "Rp 390.000",
    monthlyUsd: "$79",
    yearlyUsd: "$64",
    unitLabel: { id: "/ bulan", en: "/ month" },
    features: {
      id: [
        "Hingga 25 laptop/PC Windows",
        "Akses peran Admin & Viewer (Read-Only) terpisah",
        "Remote Software Manager via winget (update & install)",
        "Ekspor Audit Log & Aktivitas Aplikasi (CSV / JSON)",
        "Broadcast perintah serentak & Wake-on-LAN",
        "Prioritas dukungan setup & pembaruan OTA SHA-256",
      ],
      en: [
        "Up to 25 Windows laptops or desktops",
        "Separate Admin & Viewer (Read-Only) access roles",
        "Remote Software Manager via winget (upgrade & install)",
        "CSV & JSON exports for Audit Log and App Activity",
        "Fleet-wide command broadcast & Wake-on-LAN",
        "Priority onboarding & SHA-256 verified OTA updates",
      ],
    },
  },
];

export const SELF_HOSTED_PLAN = {
  id: "self_hosted" as PlanId,
  name: { id: "Lisensi Self-Hosted (BYOK)", en: "Self-Hosted License (BYOK)" },
  priceIdr: "Rp 490.000",
  priceUsd: "$49",
  billingNote: {
    id: "Sekali bayar. Pakai API key Gemini & database Supabase milik sendiri.",
    en: "One-time payment. Bring your own Gemini API key and Supabase project.",
  },
  bullets: {
    id: [
      "Source lengkap gatot-web + builder GatotAgent.exe",
      "Tanpa biaya langganan bulanan, data 100% di akun kamu",
      "Panduan deploy Vercel & Supabase siap jalan dalam 15 menit",
    ],
    en: [
      "Full gatot-web source + GatotAgent.exe builder script",
      "Zero monthly recurring fees; 100% data ownership",
      "Step-by-step Vercel & Supabase deployment guide",
    ],
  },
};

export interface PreviewScenario {
  id: "voice" | "computer_use" | "second_brain" | "telegram";
  tabLabel: { id: string; en: string };
  badge: string;
  inputLabel: { id: string; en: string };
  userInput: { id: string; en: string };
  trace: { id: string[]; en: string[] };
  reply: { id: string; en: string };
}

export const PREVIEW_SCENARIOS: PreviewScenario[] = [
  {
    id: "voice",
    tabLabel: { id: "Mode Telepon", en: "Voice Call" },
    badge: "HANDS-FREE",
    inputLabel: { id: "Suara kamu (Mic aktif otomatis)", en: "Your voice (Auto-listening)" },
    userInput: {
      id: "\"Gatot, buka Chrome di laptop kantor, cek pemakaian RAM, terus kecilin volume.\"",
      en: "\"Gatot, open Chrome on my office laptop, check RAM usage, and lower the volume.\"",
    },
    trace: {
      id: [
        "tool: open_app -> chrome.exe (PID 14820)",
        "telemetry: CPU 18% | RAM 54% (8.6 / 16 GB)",
        "tool: set_volume -> 25%",
      ],
      en: [
        "tool: open_app -> chrome.exe (PID 14820)",
        "telemetry: CPU 18% | RAM 54% (8.6 / 16 GB)",
        "tool: set_volume -> 25%",
      ],
    },
    reply: {
      id: "Chrome sudah dibuka di BIZDEV-LAPTOP. RAM sekarang 54% dan volume diturunkan ke 25%. Ada perintah lain?",
      en: "Chrome is open on BIZDEV-LAPTOP. RAM is at 54% and volume is down to 25%. Anything else?",
    },
  },
  {
    id: "computer_use",
    tabLabel: { id: "Computer-Use", en: "Computer-Use" },
    badge: "VISION LOOP",
    inputLabel: { id: "Tujuan tugas otonom", en: "Autonomous task goal" },
    userInput: {
      id: "Buka tab baru di browser dan cari kurs USD ke IDR hari ini.",
      en: "Open a new browser tab and look up today's USD to IDR exchange rate.",
    },
    trace: {
      id: [
        "Step 1: Ambil screenshot 1920x1080 -> klik tombol tab baru (x: 0.24, y: 0.03)",
        "Step 2: Ketik 'kurs USD IDR hari ini' lalu tekan Enter",
        "Step 3: Verifikasi hasil di layar -> status: done (aksi sensitif dijaga)",
      ],
      en: [
        "Step 1: Capture 1920x1080 screen -> click new tab button (x: 0.24, y: 0.03)",
        "Step 2: Type 'USD to IDR exchange rate today' and press Enter",
        "Step 3: Verify search results on screen -> status: done (guardrails active)",
      ],
    },
    reply: {
      id: "Selesai dalam 3 langkah. Tab pencarian kurs USD ke IDR sudah tampil di layar laptop.",
      en: "Completed in 3 steps. The USD to IDR exchange rate search is now open on your laptop.",
    },
  },
  {
    id: "second_brain",
    tabLabel: { id: "Second Brain", en: "Second Brain" },
    badge: "LOCAL RAG",
    inputLabel: { id: "Pertanyaan ke dokumen lokal laptop", en: "Question to local laptop files" },
    userInput: {
      id: "Berapa total anggaran vendor yang tertulis di dokumen Proposal Q3?",
      en: "What is the total vendor budget listed in the Q3 Proposal document?",
    },
    trace: {
      id: [
        "rag_search: memindai 42 dokumen di Documents & Desktop",
        "match #1: Proposal_Q3_2026.pdf (skor relevansi tinggi)",
        "match #2: Rincian_Budget_Q3.csv",
      ],
      en: [
        "rag_search: scanned 42 files across Documents & Desktop",
        "match #1: Proposal_Q3_2026.pdf (top match)",
        "match #2: Budget_Breakdown_Q3.csv",
      ],
    },
    reply: {
      id: "Berdasarkan Proposal_Q3_2026.pdf dan Rincian_Budget_Q3.csv, total anggaran vendor adalah Rp 48.500.000 dengan termin 2 kali pembayaran.",
      en: "According to Proposal_Q3_2026.pdf and Budget_Breakdown_Q3.csv, total vendor budget is Rp 48,500,000 split across two milestones.",
    },
  },
  {
    id: "telegram",
    tabLabel: { id: "Bot Telegram", en: "Telegram Bot" },
    badge: "2-WAY BOT",
    inputLabel: { id: "Pesan kamu di Telegram", en: "Your message on Telegram" },
    userInput: {
      id: "/screen lalu /cleanup",
      en: "/screen then /cleanup",
    },
    trace: {
      id: [
        "webhook: verifikasi Chat ID pemilik",
        "dispatch: screen -> kirim JPEG layar langsung ke chat Telegram",
        "dispatch: cleanup -> hapus 1.2 GB file Temp & Recycle Bin",
      ],
      en: [
        "webhook: verified owner Chat ID",
        "dispatch: screen -> sent live desktop JPEG directly to Telegram",
        "dispatch: cleanup -> cleared 1.2 GB from Temp & Recycle Bin",
      ],
    },
    reply: {
      id: "Foto layar BIZDEV-LAPTOP sudah dikirim. Pembersihan Temp selesai (1.2 GB dibebaskan).",
      en: "Desktop snapshot from BIZDEV-LAPTOP sent. Cleanup finished (1.2 GB freed).",
    },
  },
];

export const COPY = {
  id: {
    nav: {
      features: "Kemampuan",
      architecture: "Cara Kerja",
      pricing: "Harga",
      waitlist: "Early Access",
      auth: "Masuk / Daftar",
      account: "Akun Saya",
    },
    hero: {
      eyebrow: "GATOT REMOTE FLEET v6",
      title: "Kendalikan semua laptop Windows kamu lewat suara, browser, dan Telegram.",
      desc: "Satu agen ringan di Windows (GatotAgent.exe) tanpa port forwarding. Cek layar, jalankan tugas AI otonom, cari isi dokumen lokal, dan pantau kesehatan armada laptop dari HP mana pun.",
      ctaSignup: "Daftar Akun SaaS",
      ctaWa: "Order via WhatsApp",
      ctaWaitlist: "Gabung Waitlist",
      meta: "Berjalan di Windows 10/11 | Tanpa VPN atau buka port router | Data di database privat",
    },
    spotlight: {
      eyebrow: "AI OTONOM & SUARA",
      title: "Bicara langsung seperti menelepon asisten, atau serahkan klik layar ke Vision Agent.",
      body: "Mode Telepon membuat mikrofon mendengarkan perintahmu, mengirimkannya ke PC, membacakan jawaban Gatot, lalu kembali mendengarkan secara otomatis. Saat butuh aksi multi-langkah di layar, Computer-Use Agent melihat screenshot dan mengeksekusi klik atau ketikan dengan pagar pengaman terhadap aksi destruktif.",
      points: [
        "Mode Telepon Hands-Free berbasis Web Speech API & TTS bahasa Indonesia.",
        "Computer-Use Agent membatasi maksimal 4 langkah per tugas dan memblokir transaksi atau penghapusan file.",
        "Mode Privasi di System Tray Windows untuk menjeda semua akses remote dalam 1 klik.",
      ],
    },
    dual: {
      brainTitle: "Private Second Brain di file lokal kamu",
      brainDesc: "Tanya isi PDF, DOCX, TXT, MD, atau CSV di folder Documents dan Desktop tanpa perlu upload seluruh folder ke cloud. Agen hanya mengirim potongan teks yang relevan ke AI untuk dijawab beserta nama file sumbernya.",
      tgTitle: "Bot Telegram 2 arah, langsung dari chat",
      tgDesc: "Tidak sempat buka browser? Kirim /status, /screen, /lock, /cleanup, atau perintah bahasa bebas ke bot Telegram pribadi kamu. Watchdog proses dan alert RAM/baterai juga langsung masuk ke chat yang sama.",
    },
    matrix: {
      eyebrow: "SEMUA YANG SUDAH TERSEDIA DI v6",
      title: "Dibangun untuk operator yang memegang lebih dari satu komputer.",
      items: [
        {
          name: "Multi-Monitor & Remote Click",
          detail: "Pilih Monitor 1, Monitor 2, atau semua layar, klik langsung di gambar screenshot, dan rekam klip WebP hingga 15 detik.",
        },
        {
          name: "AI Process & Idle Watchdog",
          detail: "Pantau render video, build kode, atau CPU idle di latar belakang lalu kirim kabar otomatis ke Telegram begitu selesai.",
        },
        {
          name: "Remote Software Manager (winget)",
          detail: "Periksa aplikasi yang butuh pembaruan, klik Update, atau install aplikasi baru via winget ID dari browser.",
        },
        {
          name: "Smart Automation Rules (IFTTT)",
          detail: "Atur kondisi otomatis berbasis baterai, RAM, atau CPU untuk memicu popup pengingat, cleanup, atau sleep/lock.",
        },
        {
          name: "Offline Command Queue",
          detail: "Titipkan perintah saat laptop mati. Begitu GatotAgent.exe menyala dan online, antrean langsung dieksekusi.",
        },
        {
          name: "Transfer Lintas Laptop",
          detail: "Salin clipboard atau kirim file langsung dari Laptop A ke folder Downloads/GatotDrop di Laptop B.",
        },
        {
          name: "AI Daily Briefing & Ekspor Log",
          detail: "Dapatkan ringkasan kondisi seluruh armada tiap pagi serta ekspor Audit Log dan Aktivitas Aplikasi ke CSV atau JSON.",
        },
        {
          name: "Peran Admin vs Viewer + OTA SHA-256",
          detail: "Bagikan akses pantau Read-Only lewat passcode Viewer, serta perbarui agen jarak jauh dengan verifikasi hash SHA-256.",
        },
      ],
    },
    arch: {
      eyebrow: "ARSITEKTUR RINGKAS",
      title: "Dua komponen, tanpa setting router yang rumit.",
      steps: [
        {
          step: "01",
          title: "Pasang GatotAgent.exe di laptop Windows",
          desc: "Satu file executable berjalan senyap di System Tray tanpa jendela CMD. Mengirim heartbeat terenkripsi keluar (outbound HTTPS) sehingga aman di balik NAT, Wi-Fi kantor, atau tethering HP.",
        },
        {
          step: "02",
          title: "Kendalikan dari Web Console atau Telegram",
          desc: "Buka konsol dari HP atau browser mana pun untuk chat suara, melihat layar, menjalankan aturan otomatis, atau mengelola banyak laptop sekaligus. Jika PC sedang offline, chat tetap berjalan via Gemini Cloud.",
        },
      ],
    },
    pricing: {
      eyebrow: "HARGA TRANSPARAN",
      title: "Mulai dari satu laptop pribadi sampai armada kantor.",
      subtitle: "Pilih langganan SaaS bulanan/tahunan, atau ambil lisensi Self-Hosted sekali bayar jika ingin pakai API key sendiri.",
      monthly: "Bulanan",
      yearly: "Tahunan (Hemat ~20%)",
      ctaSignup: "Daftar Paket Ini",
      ctaWa: "Order via WhatsApp",
    },
    waitlist: {
      eyebrow: "EARLY ACCESS & ORDER LANGSUNG",
      title: "Amankan slot SaaS Early Access atau langsung aktifkan hari ini.",
      desc: "Isi form di sebelah kiri untuk masuk daftar prioritas peluncuran SaaS multi-tenant, atau hubungi langsung via WhatsApp untuk aktivasi lisensi sekarang juga.",
      nameLabel: "Nama Lengkap",
      emailLabel: "Email Aktif",
      waLabel: "Nomor WhatsApp (Opsional)",
      planLabel: "Paket yang Diminati",
      devicesLabel: "Jumlah Laptop / PC",
      noteLabel: "Kebutuhan Singkat (Opsional)",
      submit: "Daftar Early Access",
      submitting: "Menyimpan...",
      waCardTitle: "Butuh langsung pakai hari ini?",
      waCardDesc: "Kami bantu setup lisensi Personal, Team, maupun Self-Hosted langsung lewat WhatsApp beserta panduan instalasi GatotAgent.exe.",
      waCardBtn: "Chat WhatsApp Sekarang",
      consoleBtn: "Buka Live Console",
    },
    footer: {
      note: "Gatot Remote Fleet. Kontrol cerdas untuk laptop Windows dari mana saja.",
      privacy: "Kebijakan Privasi",
      terms: "Syarat & Ketentuan",
      console: "Remote Console",
      auth: "Portal Akun",
    },
  },
  en: {
    nav: {
      features: "Capabilities",
      architecture: "How It Works",
      pricing: "Pricing",
      waitlist: "Early Access",
      auth: "Sign In / Up",
      account: "My Account",
    },
    hero: {
      eyebrow: "GATOT REMOTE FLEET v6",
      title: "Control every Windows laptop by voice, browser, and Telegram.",
      desc: "One lightweight Windows agent (GatotAgent.exe) with zero port forwarding. Inspect screens, run autonomous Vision actions, query local documents, and manage your fleet from any phone.",
      ctaSignup: "Create SaaS Account",
      ctaWa: "Order via WhatsApp",
      ctaWaitlist: "Join Waitlist",
      meta: "Runs on Windows 10/11 | No VPN or router port forwarding | Private database backend",
    },
    spotlight: {
      eyebrow: "AUTONOMOUS AI & VOICE",
      title: "Talk hands-free like a phone call, or hand screen clicks to the Vision Agent.",
      body: "Voice Call mode listens automatically, sends your command to your PC, reads Gatot's answer aloud, and resumes listening. When a task needs multi-step desktop interaction, the Computer-Use Agent inspects the screen and executes clicks or keystrokes with hard guardrails against destructive actions.",
      points: [
        "Continuous Hands-Free Voice Call powered by Web Speech API & browser TTS.",
        "Computer-Use Agent caps runs at 4 steps and blocks financial or file-deletion actions.",
        "One-click Privacy Pause in the Windows System Tray halts all remote control immediately.",
      ],
    },
    dual: {
      brainTitle: "Private Second Brain over your local files",
      brainDesc: "Ask questions across PDF, DOCX, TXT, MD, and CSV files in Documents and Desktop without uploading entire folders. The agent sends only relevant excerpts to AI and cites the exact filenames.",
      tgTitle: "Two-way Telegram bot right from chat",
      tgDesc: "Away from the web console? Send /status, /screen, /lock, /cleanup, or plain-language commands to your private Telegram bot. Watchdog alerts and RAM/battery warnings arrive in the same thread.",
    },
    matrix: {
      eyebrow: "SHIPPED IN v6",
      title: "Built for operators who run more than one machine.",
      items: [
        {
          name: "Multi-Monitor & Remote Click",
          detail: "Switch between Monitor 1, Monitor 2, or all displays, click directly on the screenshot, and record WebP clips up to 15s.",
        },
        {
          name: "AI Process & Idle Watchdog",
          detail: "Watch long renders, builds, or CPU idle state in the background and receive a Telegram ping the moment it finishes.",
        },
        {
          name: "Remote Software Manager (winget)",
          detail: "List outdated Windows apps, trigger one-click upgrades, or install new packages by winget ID from your browser.",
        },
        {
          name: "Smart Automation Rules (IFTTT)",
          detail: "Define battery, RAM, or CPU thresholds that automatically trigger reminders, disk cleanup, or sleep/lock.",
        },
        {
          name: "Offline Command Queue",
          detail: "Queue commands while a laptop is powered off. They run automatically the instant GatotAgent.exe reconnects.",
        },
        {
          name: "Cross-Laptop Transfer",
          detail: "Sync clipboard text or drop files directly from Laptop A into Downloads/GatotDrop on Laptop B.",
        },
        {
          name: "AI Daily Briefing & Log Exports",
          detail: "Generate a morning fleet health summary and export Audit Logs or App Activity to CSV and JSON.",
        },
        {
          name: "Admin vs Viewer Roles + SHA-256 OTA",
          detail: "Share read-only monitoring via a Viewer passcode and push agent updates verified by SHA-256 checksums.",
        },
      ],
    },
    arch: {
      eyebrow: "LEAN ARCHITECTURE",
      title: "Two moving parts, zero router configuration.",
      steps: [
        {
          step: "01",
          title: "Run GatotAgent.exe on your Windows laptop",
          desc: "A single silent executable sits in the Windows System Tray with no terminal window. It uses outbound HTTPS heartbeats, working cleanly behind NAT, office Wi-Fi, or mobile hotspots.",
        },
        {
          step: "02",
          title: "Operate from the Web Console or Telegram",
          desc: "Open the console from any phone or browser for voice commands, live screen view, automation rules, and fleet management. When your PC is offline, chat seamlessly stays available via Gemini Cloud.",
        },
      ],
    },
    pricing: {
      eyebrow: "CLEAR PRICING",
      title: "From a single personal laptop to an entire office fleet.",
      subtitle: "Choose a managed SaaS subscription, or pick a one-time Self-Hosted license to run on your own API keys.",
      monthly: "Monthly",
      yearly: "Yearly (Save ~20%)",
      ctaSignup: "Choose This Plan",
      ctaWa: "Order via WhatsApp",
    },
    waitlist: {
      eyebrow: "EARLY ACCESS & DIRECT ORDER",
      title: "Reserve your SaaS Early Access spot or activate today.",
      desc: "Submit the form on the left to join the priority multi-tenant SaaS rollout, or message us on WhatsApp for immediate license activation.",
      nameLabel: "Full Name",
      emailLabel: "Work or Personal Email",
      waLabel: "WhatsApp Number (Optional)",
      planLabel: "Preferred Plan",
      devicesLabel: "Number of Laptops / PCs",
      noteLabel: "Brief Use Case (Optional)",
      submit: "Join Early Access",
      submitting: "Saving...",
      waCardTitle: "Need to deploy today?",
      waCardDesc: "Reach out directly on WhatsApp for Personal, Team, or Self-Hosted licensing and guided GatotAgent.exe setup.",
      waCardBtn: "Chat on WhatsApp",
      consoleBtn: "Open Live Console",
    },
    footer: {
      note: "Gatot Remote Fleet. Practical remote AI control for Windows laptops.",
      privacy: "Privacy Policy",
      terms: "Terms of Service",
      console: "Remote Console",
      auth: "Account Portal",
    },
  },
} as const;
