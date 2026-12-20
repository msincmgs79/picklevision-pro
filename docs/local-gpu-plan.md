# Plan: switching PickleVision analysis to the RTX 4070 laptop with no feature changes

*Written 20 Dec 2026. This is a research plan, and nothing has been built yet.*

## 1. The rule this plan follows
The app must look and behave exactly the same for every user. That means:
- **No frontend change is needed to switch over.** The browser keeps calling the same Railway URLs, with the same requests, and gets the same JSON shapes back.
- **Railway falls back automatically.** If the laptop is asleep, offline or busy, Railway uses Roboflow as it does today, so nobody sees an error.
- **One switch turns it off.** Unsetting one Railway environment variable puts everything back to how it is today, within a minute.
- **New models go live only when they score at least as well as today's on the same test videos.**

## 2. What the app uses today (from the picklevision-pro code)
The browser calls the Railway FastAPI service directly (`NEXT_PUBLIC_RAILWAY_INFERENCE_URL`, in `src/lib/analysis.ts`).

| Endpoint | Feature in the app | Engine today | Moves to laptop? |
|---|---|---|---|
| `/infer` | Ball detection, in/out calls, ball map | Roboflow RF-DETR (`picklevision-pro/2`) + court homography | **Yes** (ball detection only) |
| `/track` | Ball trajectories / rallies (20 s window or full video) | Roboflow, "local" (PickleVision v1) or colour detector | **Yes** |
| `/players` | Player court coverage + heatmap grid, kitchen % | Person detector | **Yes** |
| `/player-breakdown` (+ `-status`) | Per-player cards: coverage, rating, coach notes | Person detector + Gemini | **Only the detection part**; Gemini stays |
| `/analyze-shots` | AI Shot Breakdown, the 5 skill ratings | Gemini 2.5 Flash | **No**, stays on Railway |
| `/reel` | Highlight reel cutting | ffmpeg on Railway | **No** |
| Drills, coach, Stripe, share, storage | Vercel API routes | Vercel / Supabase | **No** |

Only the per-frame vision work moves. Court calibration, in/out logic, trajectory grouping, Gemini coaching, credits and billing all stay exactly where they are.

**A catch I found in the code:** the Match Player shows the detector name from the `detector` field. It recognises only `"local"` and `"roboflow"`, and anything else is shown as "basic (colour)" (`MatchPlayer.tsx` line 1339). The laptop must report `"roboflow"` while it runs the same model, or we add one label line to the UI before any new model goes live.

## 3. Recommended design: the laptop as a "GPU worker" behind Railway

```
Browser → Railway (unchanged URLs + JSON)
             │
             ├─ LOCAL_GPU_URL set and laptop healthy? → Laptop GPU worker (via Cloudflare Tunnel)
             │                                          returns detections, same shape
             └─ otherwise / error / timeout ─────────→ Roboflow hosted (exactly as today)
```

- **Railway stays in charge.** It downloads the video, samples frames, maps points to the court and builds the result as today. The only change is which detector it calls for each batch of frames. This is the same design already written up in `docs/self-host-plan.md`, with the laptop in place of Modal.
- **Laptop worker:** a small Python FastAPI app on the laptop with one endpoint, `POST /detect` (`{frames, model: "ball" | "person"}` → detections in `{x, y, w, h, class, confidence}` form). It is protected by a secret key header.
- **Connection:** Cloudflare Tunnel (`cloudflared`, free) gives the laptop a fixed https address with no router changes. You already use Cloudflare for R2.
- **Health check:** Railway calls the laptop's `/health` endpoint, caches the answer for 30 s, and skips the laptop whenever it fails. Each batch gets a timeout of about 20 s and falls back to Roboflow on error.

**Why not point the browser straight at the laptop?** When the laptop sleeps, the whole analysis side of the app would go down, and every feature would depend on your home internet. Putting it behind Railway with a fallback is the only setup that meets the "no feature affected in any way" rule.

## 4. Steps

### Phase 0: groundwork (no user-visible change)
1. **Get the Railway backend code into GitHub.** It is not in picklevision-pro or any repo I can reach. I need to know where `main.py` lives.
2. **Build a golden test set:** 10 real match videos of different lighting, camera angles and lengths, with court corners saved. For each one, save today's JSON from `/infer`, `/track` (full video), `/players` and `/player-breakdown`.
3. **Write a comparison script** that checks the same JSON fields and types, plus detections found, in/out agreement, trajectory count, coverage grid similarity and net %, and the gap from today's output.

### Phase 1: same model, new place (results should match)
4. **Laptop setup (Windows 11, `C:\Users\marti`):** NVIDIA Game Ready/Studio driver, Python 3.11 (native Windows, venv in `C:\Users\marti\picklevision-gpu`), PyTorch CUDA 12.x wheels, `onnxruntime-gpu`. Use WSL2 + Ubuntu only if a library (e.g. mmcv) won't build natively. Power plan: plugged in, sleep off while the worker runs. Install the worker as a Windows service (NSSM) and `cloudflared service install` so both start at boot. Then and Roboflow's open-source `inference` server (or `rfdetr` + ONNX Runtime GPU). Download the existing `picklevision-pro/2` RF-DETR weights; Roboflow lets every plan, Free included, download RF-DETR weights. Add a standard COCO person model with an Apache or MIT licence (RF-DETR or RTMDet, not Ultralytics YOLO).
5. **Build the laptop worker** (`/detect`, `/health`, key check, batching of 16 to 32 frames) (already covered in step 4).
6. **Railway change, behind a flag:** add `LOCAL_GPU_URL`, `LOCAL_GPU_KEY` and `LOCAL_GPU_MODE=off|shadow|on`. With no variables set, behaviour is identical to today.
7. **Shadow mode (1 to 2 weeks):** users still get Roboflow results. Railway also sends the same frames to the laptop and logs the differences. Pass mark: results the same as Roboflow within a small tolerance on the golden set and on live traffic.
8. **Switch on:** `LOCAL_GPU_MODE=on`, with Roboflow fallback still wired. Watch the fallback rate and job times for a week. Rollback means setting it back to `off`.

### Phase 2: better models (only if they beat today's)
9. Add TrackNetV3 ball tracking, RTMPose and ByteTrack in the worker as new model options (`model: "ball_v2"`). They sit behind a second flag, `LOCAL_GPU_BALL_MODEL`.
10. Fine-tune TrackNetV3 on pickleball frames (existing Roboflow labels plus new ones). Run the golden set and switch only if detections and in/out agreement are at least as good.
11. Add the detector label to the UI first (for example "PickleVision v2 (AI)"), then flip the flag.

### Phase 3: new features (added on, existing ones untouched)
12. Hit and bounce events, shot types and richer heatmaps come back as **new optional JSON fields**. The current UI ignores fields it doesn't know, so nothing changes until we build screens for them.

## 5. Risks and how each is covered
| Risk | Cover |
|---|---|
| Laptop off, asleep or rebooting | Health check plus automatic Roboflow fallback |
| Home upload speed too slow for frame batches | Send JPEG frames at the current sample rate; shadow mode measures it before go-live. If it's too slow, send the signed video URL to the laptop and let it download the video itself |
| Results differ from today | Phase 1 uses the same weights; shadow mode plus the golden set gate every change |
| Laptop overheating or VRAM limits | One job at a time (queue); 8 GB is plenty for these models |
| Security of an exposed laptop | Tunnel only (no open ports), secret key header, worker does detection only and holds no database keys |
| Credits and billing | Unchanged, because credit checks happen in the browser and Supabase before the call |
| Licence | Only MIT or Apache models in the paid product; RF-DETR Small and Medium are Apache |

## 6. What it saves
`docs/self-host-plan.md` puts Roboflow at about $1.25 per video. On the laptop that cost goes to roughly zero (electricity only). Roboflow stays as the fallback, so you only pay for videos it actually handles.

## 7. Needed from Martin
1. Where the Railway backend code lives (repo or folder), so it can go into GitHub.
2. Whether it can stay plugged in and awake while matches are being analysed.
3. The Roboflow connector sign-in has expired; reconnect it if you want me to check the model and export its weights.

## Sources
- Roboflow weight downloads (all plans, RF-DETR included): https://docs.roboflow.com/deploy/download-roboflow-model-weights
- RF-DETR licences: https://roboflow.com/model-licenses/rf-detr
- Cloudflare Tunnel: https://developers.cloudflare.com/tunnel/get-started/
- Repo: `src/lib/analysis.ts`, `src/components/MatchPlayer.tsx`, `docs/self-host-plan.md`, `docs/architecture.md`
