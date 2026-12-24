# Public https address via Tailscale Funnel (free, fixed *.ts.net hostname).
# Swappable: when a domain is on Cloudflare, use CLOUDFLARE-TUNNEL.md instead.
# Prereq: install Tailscale for Windows (tailscale.com/download) and sign in once.
# Funnel must be allowed for this device: the first run prints a link to enable it.

$ErrorActionPreference = "Stop"
try { tailscale version | Out-Null } catch { Write-Host "Install Tailscale from https://tailscale.com/download/windows and sign in, then re-run." -ForegroundColor Red; exit 1 }

# Runs in the background and persists across reboots (Tailscale runs as a Windows service).
tailscale funnel --bg 8000
tailscale funnel status

$dns = (tailscale status --json | ConvertFrom-Json).Self.DNSName.TrimEnd('.')
$url = "https://$dns"
Write-Host "`nPublic address: $url" -ForegroundColor Green
try { Invoke-RestMethod "$url/health" -TimeoutSec 15 } catch { Write-Host "Health check over the public address failed (DNS can take a minute). Try: $url/health" -ForegroundColor Yellow }
Write-Host "`nThis is the URL to use later for NEXT_PUBLIC_RAILWAY_INFERENCE_URL and RAILWAY_INFERENCE_URL in Vercel. Don't change Vercel yet." 
Write-Host "To stop the public address: tailscale funnel reset"
