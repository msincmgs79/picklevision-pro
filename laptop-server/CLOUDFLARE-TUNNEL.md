# Swap to Cloudflare Tunnel (when a domain is on Cloudflare)

Tailscale Funnel is the free starting address. Once you own a domain on the
"Picklevision Account" in Cloudflare, switch to a branded address like
`https://api.<your-domain>`. The API itself doesn't change.

1. Install cloudflared: `winget install --id Cloudflare.cloudflared`
2. In the Cloudflare dashboard: **Zero Trust > Networks > Tunnels > Create a tunnel**
   (type Cloudflared), name it `picklevision-api`, pick **Windows**, and run the
   `cloudflared.exe service install <token>` command it shows (Admin PowerShell).
   That installs it as a Windows service that starts at boot.
3. In the tunnel's **Public Hostname** tab: subdomain `api`, your domain,
   service `http://localhost:8000`.
4. Check: `https://api.<your-domain>/health` returns `{"status":"healthy"}`.
5. Turn off Funnel: `tailscale funnel reset`.
6. Only at cut-over: set the Vercel env vars to the new address and redeploy.

**Know before you switch:** Cloudflare cuts off any request that waits more than
125 s for its first response (error 524). Long `/infer`, full-video `/track` and
`/reel` calls must move to the start-job-then-poll pattern first, like
`/player-breakdown` already uses (see docs/local-gpu-plan.md, section 4).
