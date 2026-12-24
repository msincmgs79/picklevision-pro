# PickleVision analysis API on the laptop (RTX 4070)

This runs the backend (`backend` branch, `railway/`) on the laptop's GPU, with our own
models instead of the Ultralytics ones, and gives it a public https address. **Nothing here changes Railway or Vercel.** The
live app keeps using Railway until the cut-over step in `docs/local-gpu-plan.md`.

## What's here
| File | What it does |
|---|---|
| `Dockerfile.gpu` | The Railway Dockerfile with the CUDA build of PyTorch, and Ultralytics replaced at build time (`patches/replace_ultralytics.py`) |
| `detectors.py` | Ball and player finding: our TrackNetV3-style tracker (MIT) and RF-DETR (Apache-2.0) |
| `display_video.py` | Reads each video as the picture users see (some exports are stored squashed), so tapped court corners fit |
| `plan_check.py` | Only analyses videos attached to a match of the signed-in user (off until `REQUIRE_PLAN=1`, see `.env.example`) |
| `docker-compose.yml` | Runs it with the GPU, `restart: always`, on `127.0.0.1:8000` only |
| `.env.example` | Settings (only the Gemini key is secret; copy to `.env`; never commit it) |

**No Roboflow.** Ball and player detection run on the laptop's own models (`detectors.py`: our ball tracker, and RF-DETR for people). The compose file forces local mode, empties the Roboflow key and blocks Roboflow's hosts. The build also relaxes a leftover check that made Player coverage and Player ratings refuse to run without a Roboflow key, even though they already use the local person model.
| `setup.ps1` | Checks driver, Docker and GPU, pulls the backend code, builds, starts, health-checks, confirms CUDA |
| `funnel.ps1` | Free public address through Tailscale Funnel (`https://<laptop>.<tailnet>.ts.net`) |
| `CLOUDFLARE-TUNNEL.md` | Swap to `https://api.<your-domain>` once a domain is on Cloudflare |
| `golden/` | Capture results from Railway and from the laptop, and compare them |

## One-time install (about 30 minutes)
1. **NVIDIA driver 580 or newer** (NVIDIA app → Drivers), then reboot.
2. **Docker Desktop** for Windows with the WSL2 engine on. Settings → General → "Start Docker Desktop when you sign in" on.
3. **Git for Windows** and **Tailscale** (sign in once).
4. **Power:** Settings → System → Power: sleep "Never" when plugged in. Control Panel → Power Options → lid close: "Do nothing". Windows Update → active hours. Turn on your laptop maker's battery charge limit (60-80%).
5. Folder layout:
   ```
   C:\Users\marti\picklevision-gpu\
     laptop-server\   ← this folder
     backend\         ← setup.ps1 clones the backend branch here
   ```

## Run
```powershell
cd C:\Users\marti\picklevision-gpu\laptop-server
copy .env.example .env      # fill in GEMINI_API_KEY from Railway > Variables (no Roboflow key needed)
powershell -ExecutionPolicy Bypass -File .\setup.ps1
powershell -ExecutionPolicy Bypass -File .\funnel.ps1
```
Re-run `setup.ps1` whenever the backend branch changes.
Useful: `docker logs -f picklevision-api` · `docker compose restart` · `docker compose down`.

## Check it matches Railway (before any cut-over)
```powershell
cd golden
copy videos.example.json videos.json   # 10 matches: signed video URL + court corners
pip install requests
python capture.py --base https://picklevision-pro-production.up.railway.app --label railway
python capture.py --base http://127.0.0.1:8000 --label laptop
python compare.py railway laptop       # PASS/FAIL per video and endpoint, plus timings
```
Railway is set to sleep when idle, so the first call can take a while to wake it.

## Tested
Built and started on Linux (no GPU there): the image builds, the device patch applies,
`/health` answers, and both models load and run.
