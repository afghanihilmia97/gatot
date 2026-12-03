$ErrorActionPreference = "Stop"

$RootDir = "D:\Gani\Mark-XXXIX-OR-main"
$Python  = Join-Path $RootDir ".venv\Scripts\python.exe"
$DistDir = Join-Path $RootDir "dist\GatotAgentBundle"

Push-Location $RootDir
try {
    Write-Host "[1/3] Memastikan PyInstaller terpasang..." -ForegroundColor Cyan
    & $Python -m PyInstaller --version | Out-Null

    Write-Host "[2/3] Membangun GatotAgent.exe (single-file, tanpa jendela CMD)..." -ForegroundColor Cyan
    & $Python -m PyInstaller `
        --noconfirm `
        --onefile `
        --noconsole `
        --name "GatotAgent" `
        --hidden-import "google.genai" `
        --hidden-import "pystray._win32" `
        --hidden-import "actions.open_app" `
        --hidden-import "actions.open_virtual_office" `
        --hidden-import "actions.web_search" `
        --hidden-import "actions.weather_report" `
        --hidden-import "actions.computer_settings" `
        --hidden-import "actions.file_controller" `
        --hidden-import "actions.browser_control" `
        --hidden-import "actions.reminder" `
        --hidden-import "actions.youtube_video" `
        --hidden-import "actions.computer_control" `
        gatot_agent.py

    Write-Host "[3/3] Menyiapkan paket distribusi di dist\GatotAgentBundle..." -ForegroundColor Cyan
    if (-not (Test-Path $DistDir)) { New-Item -ItemType Directory -Path $DistDir | Out-Null }
    $builtExe = Join-Path $RootDir "dist\GatotAgent.exe"
    $hash = (Get-FileHash -Path $builtExe -Algorithm SHA256).Hash
    [System.IO.File]::WriteAllText((Join-Path $RootDir "dist\GatotAgent.exe.sha256"), "$hash  GatotAgent.exe`n", [System.Text.UTF8Encoding]::new($false))
    try {
        Copy-Item $builtExe (Join-Path $DistDir "GatotAgent.exe") -Force
        Copy-Item (Join-Path $RootDir "dist\GatotAgent.exe.sha256") (Join-Path $DistDir "GatotAgent.exe.sha256") -Force
    } catch {
        Write-Host "      Catatan: GatotAgent.exe lama masih berjalan. Jalankan Stop-Process dulu lalu copy manual." -ForegroundColor Yellow
    }

    $apiCfg = Get-Content (Join-Path $RootDir "config\api_keys.json") | ConvertFrom-Json
    $agentCfg = @{
        hub_url = "https://gatot-web.vercel.app"
        fleet_secret = $apiCfg.bridge_secret
        gemini_api_key = $apiCfg.gemini_api_key
        google_geolocation_api_key = if ($apiCfg.google_geolocation_api_key) { $apiCfg.google_geolocation_api_key } else { "" }
    } | ConvertTo-Json -Depth 4
    [System.IO.File]::WriteAllText((Join-Path $DistDir "gatot_agent.json"), $agentCfg, [System.Text.UTF8Encoding]::new($false))

    Write-Host ""
    Write-Host "==========================================================" -ForegroundColor Green
    Write-Host " BUILD SELESAI!" -ForegroundColor Green
    Write-Host " Folder siap copy ke laptop mana saja:" -ForegroundColor Green
    Write-Host "   $DistDir" -ForegroundColor Yellow
    Write-Host " Isinya: GatotAgent.exe + gatot_agent.json" -ForegroundColor Green
    Write-Host " Cukup copy 2 file itu ke laptop lain & klik 2x GatotAgent.exe." -ForegroundColor Green
    Write-Host "==========================================================" -ForegroundColor Green
} finally {
    Pop-Location
}
