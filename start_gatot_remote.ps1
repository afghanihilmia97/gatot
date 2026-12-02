$ErrorActionPreference = "Stop"

$RootDir = "D:\Gani\Mark-XXXIX-OR-main"
$WebDir  = Join-Path $RootDir "gatot-web"
$Python  = Join-Path $RootDir ".venv\Scripts\python.exe"
$PythonW = Join-Path $RootDir ".venv\Scripts\pythonw.exe"
$LogFile = Join-Path $RootDir "cloudflared_active.log"

Write-Host "[1/3] Menyalakan Gatot Local Bridge di background (tanpa jendela)..." -ForegroundColor Cyan
$portBusy = Get-NetTCPConnection -LocalPort 8765 -State Listen -ErrorAction SilentlyContinue
if ($portBusy) {
    foreach ($conn in $portBusy) {
        if ($conn.OwningProcess -gt 0) {
            Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue
        }
    }
    Start-Sleep -Milliseconds 600
}
& $Python -c "import subprocess; subprocess.Popen([r'$PythonW', r'$RootDir\gatot_bridge.py'], cwd=r'$RootDir', stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, creationflags=subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW)"
Start-Sleep -Seconds 2

Write-Host "[2/3] Menyalakan Cloudflare Tunnel di background (tanpa jendela)..." -ForegroundColor Cyan
Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 500
if (Test-Path $LogFile) { Remove-Item $LogFile -Force -ErrorAction SilentlyContinue }

& $Python -c "import subprocess; subprocess.Popen(['cloudflared', 'tunnel', '--url', 'http://127.0.0.1:8765', '--logfile', r'$LogFile'], cwd=r'$RootDir', stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, creationflags=subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW)"

$tunnelUrl = $null
for ($i = 0; $i -lt 50; $i++) {
    Start-Sleep -Milliseconds 500
    if (Test-Path $LogFile) {
        $content = Get-Content $LogFile -Raw -ErrorAction SilentlyContinue
        if ($content -match "https://[a-z0-9-]+\.trycloudflare\.com") {
            $tunnelUrl = $Matches[0]
            break
        }
    }
}

if (-not $tunnelUrl) {
    Write-Host "Gagal mendapatkan URL Cloudflare Tunnel. Cek koneksi internet." -ForegroundColor Red
    if (Test-Path $LogFile) { Get-Content $LogFile -Tail 20 }
    exit 1
}

Write-Host "      Tunnel background aktif: $tunnelUrl" -ForegroundColor Green
Write-Host "[3/3] Update URL ke Vercel & deploy production..." -ForegroundColor Cyan

Push-Location $WebDir
try {
    $tunnelUrl | npx vercel env add GATOT_BRIDGE_URL production --force
    npx vercel --prod
} finally {
    Pop-Location
}

$stillRunning = Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue
Write-Host ""
Write-Host "==========================================================" -ForegroundColor Green
Write-Host " SEMUA AKTIF DI BACKGROUND!" -ForegroundColor Green
Write-Host " Web        : https://gatot-web.vercel.app" -ForegroundColor Green
Write-Host " Tunnel URL : $tunnelUrl" -ForegroundColor Green
if ($stillRunning) {
    Write-Host " Status     : cloudflared & bridge berjalan terpisah (PID $($stillRunning[0].Id))" -ForegroundColor Green
    Write-Host " PowerShell ini sekarang BOLEH DITUTUP." -ForegroundColor Yellow
} else {
    Write-Host " Peringatan : proses cloudflared tidak terdeteksi." -ForegroundColor Red
}
Write-Host "==========================================================" -ForegroundColor Green
