# PickleVision laptop server — one-time setup + (re)start.
# Run in PowerShell:  powershell -ExecutionPolicy Bypass -File .\setup.ps1
# Safe to re-run: it pulls the latest backend code and rebuilds.
# Does NOT touch Railway or Vercel.

$ErrorActionPreference = "Stop"
$Root    = Split-Path -Parent $PSScriptRoot          # ...\picklevision-gpu
$Backend = Join-Path $Root "backend"
$Repo    = "https://github.com/msincmgs79/picklevision-pro.git"

function Step($m) { Write-Host "`n==> $m" -ForegroundColor Cyan }
function Fail($m) { Write-Host "XX  $m" -ForegroundColor Red; exit 1 }

Step "Checking NVIDIA driver"
try { $gpu = nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader; Write-Host $gpu } catch { Fail "nvidia-smi not found. Install the latest NVIDIA driver from nvidia.com, then re-run." }
# The image's PyTorch is a CUDA 13 build, which needs driver 580 or newer.
$drv = [double](($gpu -split ',')[-1].Trim().Split('.')[0])
if ($drv -lt 580) { Fail "NVIDIA driver $drv is too old (need 580+). Update it in the NVIDIA app or from nvidia.com, reboot, then re-run." }

Step "Checking Docker Desktop"
try { docker version --format '{{.Server.Version}}' | Out-Null } catch { Fail "Docker isn't running. Install Docker Desktop (WSL2 backend), start it, then re-run." }

Step "Checking Docker can see the GPU"
docker run --rm --gpus all nvidia/cuda:12.6.3-base-ubuntu24.04 nvidia-smi -L
if ($LASTEXITCODE -ne 0) { Fail "Docker can't see the GPU. In Docker Desktop: Settings > General > 'Use the WSL 2 based engine' ON, then update WSL with 'wsl --update'." }

Step "Getting backend code (backend branch)"
if (Test-Path (Join-Path $Backend ".git")) {
  git -C $Backend fetch origin backend
  git -C $Backend checkout backend
  git -C $Backend reset --hard origin/backend
} else {
  git clone --branch backend --single-branch $Repo $Backend
}
git -C $Backend log --oneline -1

Step "Checking .env"
$EnvFile = Join-Path $PSScriptRoot ".env"
if (-not (Test-Path $EnvFile)) {
  Copy-Item (Join-Path $PSScriptRoot ".env.example") $EnvFile
  Fail "Created laptop-server\.env from the example. Fill in GEMINI_API_KEY (same value as Railway), then re-run."
}
if (-not (Select-String -Path $EnvFile -Pattern '^GEMINI_API_KEY=.+' -Quiet)) { Fail "GEMINI_API_KEY is empty in laptop-server\.env" }

Step "Checking the ball tracker file"
$Ball = Join-Path $Root "models\tracknet-clean3a.pt"
if (-not (Test-Path $Ball)) { Fail "Missing $Ball. Copy tracknet-clean3a-20261230.pt from G:\My Drive\Picklevision\models there under that name, then re-run." }

Step "Building and starting the API (first build takes ~10 min)"
Push-Location $PSScriptRoot
docker compose up -d --build
Pop-Location

Step "Waiting for /health"
$ok = $false
for ($i = 0; $i -lt 40; $i++) {
  try { $r = Invoke-RestMethod http://127.0.0.1:8000/health -TimeoutSec 3; if ($r.status -eq "healthy") { $ok = $true; break } } catch {}
  Start-Sleep 3
}
if (-not $ok) { docker logs --tail 80 picklevision-api; Fail "API didn't become healthy. Logs above." }

Step "Checking the API container uses the GPU"
docker exec picklevision-api python -c "import torch,os; print('CUDA available:', torch.cuda.is_available(), '|', torch.cuda.get_device_name(0) if torch.cuda.is_available() else '-', '| INFER_DEVICE =', os.getenv('INFER_DEVICE'), '| Roboflow key set:', bool(os.getenv('ROBOFLOW_API_KEY')))"

Write-Host "`nAPI is running on http://127.0.0.1:8000 (localhost only)." -ForegroundColor Green
Write-Host "Next: .\funnel.ps1 to give it a public https address." -ForegroundColor Green
