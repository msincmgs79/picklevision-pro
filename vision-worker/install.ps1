# Install or update the Match Vision worker on the laptop (next to the analysis API).
# Run in PowerShell:  powershell -ExecutionPolicy Bypass -File install.ps1 [-Branch main]
param([string]$Branch = "main")
$ErrorActionPreference = "Stop"

$root = "$env:USERPROFILE\picklevision-gpu"
$src = "$root\vision-src"
$model = "$root\backend\railway\models\best.pt"

if (-not (Test-Path $src)) {
  git clone --depth 1 --branch $Branch --filter=blob:none --sparse https://github.com/msincmgs79/picklevision-pro.git $src
  git -C $src sparse-checkout set vision-worker
} else {
  git -C $src fetch --depth 1 origin $Branch
  git -C $src checkout -B $Branch FETCH_HEAD
}

Set-Location "$src\vision-worker"
# Keep SUPABASE_URL / SUPABASE_ANON_KEY from an earlier install (the worker refuses jobs without them).
$keep = @()
if (Test-Path .env) { $keep = Get-Content .env | Where-Object { $_ -match '^SUPABASE_(URL|ANON_KEY)=' } }
if (-not ($keep -match '^SUPABASE_URL=')) { $keep += "SUPABASE_URL=" + (Read-Host "Supabase project URL (https://<id>.supabase.co)") }
if (-not ($keep -match '^SUPABASE_ANON_KEY=')) { $keep += "SUPABASE_ANON_KEY=" + (Read-Host "Supabase anon (public) key") }
if (-not (Test-Path $model)) { Write-Host "Ball model not found at $model - Match Vision will run without ball features." -ForegroundColor Yellow; New-Item -ItemType File -Force "$src\no-ball.pt" | Out-Null; $model = "$src\no-ball.pt" }
($keep + "BALL_MODEL_FILE=$model") | Set-Content -Encoding ascii .env

docker compose up -d --build
Write-Host "Waiting for the worker to start..."
$ok = $false
for ($i = 0; $i -lt 60; $i++) {
  try { $h = Invoke-RestMethod "http://127.0.0.1:8001/health" -TimeoutSec 5; $ok = $true; break } catch { Start-Sleep 5 }
}
if (-not $ok) { docker logs --tail 80 picklevision-vision; throw "Worker did not come up." }
$h | ConvertTo-Json

# Publish it on the existing Tailscale Funnel address under /vision (the API stays at /).
tailscale funnel --bg --set-path /vision http://127.0.0.1:8001
tailscale funnel status
$dns = (tailscale status --json | ConvertFrom-Json).Self.DNSName.TrimEnd('.')
try { Invoke-RestMethod "https://$dns/vision/health" -TimeoutSec 20 | ConvertTo-Json } catch { Write-Host "Public check failed; try https://$dns/vision/health in a minute." -ForegroundColor Yellow }
