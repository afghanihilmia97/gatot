# Gatot Remote Console (`gatot-web`)

Konsol web Next.js untuk mengakses **Gatot MARK XXXIX** dari HP atau browser mana saja melalui Vercel, terhubung ke PC Windows lokal lewat `gatot_bridge.py` + Cloudflare Tunnel, dengan fallback otomatis ke **Gemini Cloud** saat PC sedang mati.

## 1. Jalankan Bridge di PC Windows

Bridge otomatis aktif di `http://127.0.0.1:8765` saat `main.py` berjalan, atau bisa dijalankan terpisah tanpa GUI:

```powershell
.\.venv\Scripts\python.exe gatot_bridge.py
```

Saat pertama kali jalan, `bridge_secret` otomatis dibuat dan disimpan di `config/api_keys.json`.

## 2. Hubungkan PC ke Internet dengan Cloudflare Tunnel

Install `cloudflared` (jika belum ada):

```powershell
winget install Cloudflare.cloudflared
```

Jalankan tunnel cepat ke port bridge lokal:

```powershell
cloudflared tunnel --url http://127.0.0.1:8765
```

Salin URL HTTPS yang muncul (contoh: `https://nama-acak.trycloudflare.com`).
*(Untuk URL permanen agar tidak berubah saat restart, gunakan Named Tunnel di Cloudflare Zero Trust.)*

## 3. Deploy `gatot-web` ke Vercel

1. Push repo ke GitHub, lalu buat project baru di Vercel.
2. Atur **Root Directory** ke `gatot-web`.
3. Tambahkan Environment Variables berikut di Vercel Project Settings:
   - `GATOT_BRIDGE_URL`: URL HTTPS dari Cloudflare Tunnel (tanpa `/` di akhir)
   - `GATOT_BRIDGE_SECRET`: nilai `bridge_secret` dari `config/api_keys.json`
   - `GATOT_WEB_PASSCODE`: passcode pribadi buatan kamu untuk login ke web
   - `GEMINI_API_KEY`: API key Gemini untuk fallback cloud saat PC offline
   - `GEMINI_MODEL`: `gemini-4-carbon`
4. Klik **Deploy**.
