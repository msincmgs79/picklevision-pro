# Plan: replacing Railway with the RTX 4070 laptop, with no feature changes

*Updated 20 Dec 2026, after Martin decided to leave Railway completely and keep the laptop on 24/7. This is a research plan, and nothing has been built yet.*

## 1. The rule
Every app feature must work exactly as it does today. Users must not notice the move, apart from analysis getting faster.

## 1a. What I found in Railway and Cloudflare (20 Dec)
- **The backend is already in GitHub:** the `backend` branch of `msincmgs79/picklevision-pro`, folder `railway/` (`main.py`, `Dockerfile`, `requirements.txt`, `models/best.pt`). Railway auto-deploys that branch with the Dockerfile on port 8000. The service is currently **sleeping** (serverless).
- **It already runs its own models, on CPU:** the "PickleVision v1" ball model (`models/best.pt`, YOLO11s fine-tune, `USE_LOCAL_MODEL=1`) and a stock `yolo11n.pt` person model, both through **Ultralytics**. Roboflow (`pickleball-detection/4`, `coco/50`) and colour detection are fallbacks. Gemini 2.5 Flash handles coaching.
- **That makes the move easier:** the same Docker image runs on the laptop. The only change is installing the CUDA build of PyTorch instead of the CPU build (one Dockerfile line, plus `--gpus all`). The same code, models and outputs on a faster GPU means the results stay the same.
- **CORS is already `*`**, so a new hostname works with no backend change.
- **Licence flag (done on the laptop build, 23 Dec 2026):** Ultralytics is AGPL-3.0, so a paid closed product needs its Enterprise licence. The laptop build now uses our own ball tracker (TrackNetV3 layout, MIT) and RF-DETR (Apache-2.0) instead, see `laptop-server/detectors.py`. The `backend` branch (Railway) still contains Ultralytics and `best.pt`: clean or delete it once Railway is shut down, and never hand that branch to a buyer.
- **No domain on Cloudflare yet:** the Picklevision Cloudflare account has no domains, and the app runs on `picklevision-clean.vercel.app`. A fixed tunnel address needs a domain on Cloudflare (about $10 a year through Cloudflare Registrar, which Martin would need to buy). The free fallback is Tailscale Funnel, which gives a fixed `*.ts.net` address.

**Update (20 Dec): no Roboflow at all.** Martin decided to drop Roboflow completely. The laptop build runs only local models (PickleVision v1 ball model + local person model), forces an empty Roboflow key, blocks Roboflow's hosts, and relaxes the leftover check that made Player coverage and Player ratings refuse to run without a key. Tested: `/players` and full-video `/track` both succeed with no key (`detector: local`). Phase 3 step 11 below no longer applies.

## 2. What moves (from the picklevision-pro code)
The browser calls the backend directly at `NEXT_PUBLIC_RAILWAY_INFERENCE_URL` (`src/lib/analysis.ts`). The Vercel route `/api/analyze` uses `RAILWAY_INFERENCE_URL`.

| Endpoint | Feature | Today | After the move |
|---|---|---|---|
| `/infer` | Ball detection, in/out, ball map | Railway + Roboflow hosted | Laptop (Roboflow at first, then a local model) |
| `/track` | Ball trajectories / rallies | Railway + Roboflow / colour detector | Laptop |
| `/players` | Coverage heatmap, kitchen % | Railway person detector | Laptop |
| `/player-breakdown` (+ `-status`) | Per-player cards (already starts a background job and polls it) | Railway + Gemini | Laptop + Gemini |
| `/analyze-shots` | AI Shot Breakdown | Railway → Gemini | Laptop → Gemini (same API key) |
| `/reel` | Highlight reel download (returns an MP4) | Railway ffmpeg | Laptop ffmpeg |

The rest stays where it is: Vercel (UI and API routes), Supabase (login, database) and storage (Supabase or R2). The laptop takes over Railway's job and nothing else.

## 3. Design
```
Browser → https://api.<your-domain> (Cloudflare Tunnel, no open ports)
             → Laptop: the same FastAPI backend in Docker with GPU access
                  ├ pulls the video from Supabase or R2 by signed URL (as today)
                  ├ ball and person detection (Roboflow hosted at first, then local GPU)
                  └ Gemini for the coaching text (as today)
```
- **Same code, same environment:** run the existing backend unchanged in **Docker Desktop on Windows** (WSL2 with NVIDIA GPU support), with the restart policy set to `always`. This is the closest match to how Railway runs it, and ffmpeg and Python versions stay the same.
- **Fixed address:** a Cloudflare Tunnel with a fixed hostname on your domain (for example `api.picklevision.app`). A random `trycloudflare.com` address won't do, because it changes on every restart.
- **The frontend needs no code change to switch over.** Update the two Vercel environment variables to the new address and redeploy. `NEXT_PUBLIC_` values are baked in at build time, so the redeploy is required.

## 4. The one real snag: Cloudflare's 125-second limit
On non-Enterprise plans, Cloudflare cuts off any request that waits more than **125 s** for a reply (error 524). Today `/infer`, full-video `/track` and `/reel` are single long requests. A long match could go over that limit even on the GPU.
**Fix:** use the same pattern `/player-breakdown` already uses. The request starts a job and returns a `jobId` straight away, and the page polls a status endpoint until the job is done. The screens, buttons and results stay the same; only how the request waits changes. For `/reel`, the laptop saves the MP4 to storage and returns a download link, which also avoids sending large files over your home upload. We build this first and test it on a Vercel preview before the switch.

## 5. Steps
**Phase 0: before anything is switched off**
1. ~~Find the backend code~~: found on the `backend` branch, `railway/`. Make a laptop Dockerfile (CUDA torch) next to the Railway one, so Railway keeps working until the switch.
2. **Copy every Railway environment variable** (Roboflow key, Gemini key, Supabase / R2 settings, CORS origins).
3. **Build the golden test set while Railway is still running:** 10 real matches with court corners. Save Railway's JSON for `/infer`, `/track` (full), `/players`, `/player-breakdown` and `/analyze-shots`. This is the baseline we compare against.

**Phase 1: laptop runs the same backend**
4. Laptop setup: NVIDIA driver, Docker Desktop with the WSL2 backend and GPU support, and the backend image built from the repo. Power: plugged in, sleep off, lid-close set to do nothing, Windows Update active hours set, and auto-login so Docker starts after a reboot.
5. `cloudflared` installed as a Windows service, with the fixed hostname. Add the new hostname to the backend's CORS list.
6. Run the golden set against the laptop. Results must match Railway's (same code and same Roboflow model, so they should be identical apart from Gemini's wording).
7. Add the job-and-poll change (section 4) and test every feature end to end on a Vercel preview that points at the laptop.

**Phase 2: switch over**
8. Change the Vercel variables to the laptop address and redeploy. Keep Railway **asleep but not deleted** for 2 weeks: enable app sleeping, or scale to zero, so it costs little or nothing. Rollback means putting the old URL back and redeploying (about 2 minutes).
9. Watch for 2 weeks with an uptime monitor (free UptimeRobot or Better Stack) checking `/health` every minute and alerting your phone.
10. Delete the Railway service.

**Phase 3: drop Roboflow fees, then upgrade models**
11. Download the existing `picklevision-pro/2` RF-DETR weights (every Roboflow plan can download RF-DETR weights) and run them on the GPU, with the `detector` value kept as `"roboflow"` or `"local"`. Gate this on the golden set.
12. Add TrackNetV3, RTMPose and ByteTrack behind a flag. Switch only when they beat the baseline on the golden set. Add the UI label first: the Match Player shows any unknown `detector` value as "basic (colour)" (`MatchPlayer.tsx` line 1339).
13. New outputs (hits, bounces, shot types) come back as new optional JSON fields, so existing screens are untouched.

## 6. 24/7 laptop risks
| Risk | Cover |
|---|---|
| Power cut | Small UPS (the laptop battery covers the laptop, but the router needs one too) |
| Home internet drops | Uptime alert; optional 4G backup router |
| Windows Update reboot | Active hours, auto-login, Docker and cloudflared set to start automatically |
| Battery wear from being plugged in 24/7 | Turn on the maker's charge limit (60-80%) in its control app |
| Heat | Cooling pad, lid open or fan profile on "balanced", one GPU job at a time |
| Security | Tunnel only (no open ports), secrets in a `.env` file outside the repo, the backend's existing auth checks stay |
| Laptop fails outright | Railway stays asleep for 2 weeks as a fallback. After that, the Docker image means any GPU PC or cloud GPU can run it within an hour |

There is no automatic fallback once Railway is deleted, so when the laptop is down, analysis is down. That trade-off comes with leaving Railway completely.

## 7. Needed from Martin
1. ~~Where the backend lives~~ (found).
2. A domain on Cloudflare for the fixed API address (PickleVision's own domain is ideal).
3. Reconnect the Roboflow connector (its sign-in expired) when we reach step 11.

## Sources
- Cloudflare 524 / 125 s proxy timeout: https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-524
- Cloudflare Tunnel: https://developers.cloudflare.com/tunnel/get-started/
- Roboflow weight downloads: https://docs.roboflow.com/deploy/download-roboflow-model-weights
- RF-DETR licences: https://roboflow.com/model-licenses/rf-detr

## Test results on the laptop (21 Dec 2026, no Railway)
Laptop server `https://mgs-book4-ultra.tailfe20fb.ts.net`, called from the live app's page the same way the app does. Compared against the results Railway saved in Supabase.

| Match | Endpoint | Saved (Railway) | Laptop (RTX 4070) | Time on laptop |
|---|---|---|---|---|
| Club doubles (28,775 frames) | `/infer` | 242 detections, 24 trajectories | **242, 24** (identical) | 24 s |
| Club doubles | `/players` | near 327 samples ~21% net, far 88 ~41% | near 317 / 21%, far 93 / 42% | 28 s |
| Club 46 (long match) | `/players` | near 962 ~2% net, far 940 ~19% | near **962** / 2%, far 935 / 19% | 195 s |
| Test video 02 (35,611 frames) | `/infer` | 516 / 14 (saved June 2026, before the v1 model existed) | 282 / 28 (v1 model) | ~26 s on the server |
| Test video 02 | `/track` full | not saved | 436 points, 78 trajectories, `detector: local` | 27 s |

- Results match Railway's wherever the saved result came from the same model. Test video 02 differs only because its saved result predates the v1 model (17 Sep 2026).
- Club 46 `/players` took 195 s: fine through Tailscale Funnel, but over Cloudflare's 125 s limit, so job-and-poll is still needed before any move to Cloudflare Tunnel.
- **Chrome on the laptop itself** asks "access devices on your local network" the first time the app calls the server (the laptop is on the tailnet, so the address resolves to a private IP). Allowed once on 21 Dec. Other users' devices don't see this.

## Switch done (21 Dec 2026)

- Vercel project `picklevision-clean`: `RAILWAY_INFERENCE_URL` and `NEXT_PUBLIC_RAILWAY_INFERENCE_URL` now point to the laptop (`https://mgs-book4-ultra.tailfe20fb.ts.net`) for Production and Preview. The public one is now a Config variable (Vercel won't let a `NEXT_PUBLIC_` variable be a Secret).
- Production was redeployed from the current `main` without the build cache, so the new address is built into the browser code.
- Checked on the live site: the match page code contains the laptop address and no `railway.app` address, and the laptop's `/health` answers from the browser.
- No app code changed. The variable names still say RAILWAY; renaming them would need a code change, so it was left alone.
- The live app now needs the laptop on, Docker Desktop running and Tailscale signed in.
- Rollback: set both variables back to the old address and redeploy (Martin has ruled out using Railway, so this is only for the record).
