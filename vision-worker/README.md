# Match Vision worker

AI broadcast-style playback for uploaded matches: glowing player outlines, ground
rings and name tags, ball trail and court lines burned into an overlay video, plus
a timeline JSON (rallies, hits, shot types, speed, distance, kitchen time,
heatmap positions) that the app's `/matches/[id]/vision` page plays in sync.

## How it fits together
1. The app page (`src/components/vision/MatchVision.tsx`) posts the match's signed
   video URL and the 4 court corners to `POST /jobs`, then polls `GET /jobs/{id}`.
2. The worker runs `mv/run.py`: RF-DETR-Seg people + masks (15 fps) → ByteTrack →
   identity stitching (A1, A2, B1, B2) → ball (every frame) → hits, rallies, shot
   types → stats → renders `overlay.mp4` (NVENC when available) + `timeline.json`.
3. When rendered, the page asks the app's `/api/storage` for two presigned PUT URLs
   (`<owner>/vision/<matchId>/overlay.mp4|timeline.json`) and hands them to
   `POST /jobs/{id}/upload`. The worker never holds storage keys.
4. The page reads the timeline through `/api/vision/[matchId]` and streams the overlay
   video from storage.

Routes are served at `/` and at `/vision/...`, so the worker works behind the laptop's
Tailscale Funnel path (`https://<host>/vision`) or on its own hostname later.

## Models and licences
| Job | Model | Licence |
|---|---|---|
| People + outlines | RF-DETR-Seg (small by default, `SEG_MODEL_SIZE`) | Apache-2.0 |
| Tracking | ByteTrack (`trackers`) | Apache-2.0 |
| Ball | PickleVision v1 (`best.pt`, mounted from the backend checkout) via Ultralytics | **AGPL-3.0, stop-gap**: swap for TrackNetV3 (MIT) before launch, or build with `LEGACY_BALL=0` |
| Ball (`BALL_BACKEND=tracknet`) | PickleVision tracker v1, TrackNetV3 layout, trained on our footage; weights are not in git, `BALL_MODEL` must point at them | MIT code (`mv/LICENSE-TrackNetV3`), our weights |
| Hits, rallies, shot types | Rules in `mv/events.py` | ours |

Shot types are rule-based estimates until we train a classifier on labelled clips.

## Laptop install
`powershell -ExecutionPolicy Bypass -File install.ps1` (uses `C:\Users\<you>\picklevision-gpu`).
Port 8001 on localhost, published at `https://<funnel-host>/vision`. The app finds it
automatically (`NEXT_PUBLIC_RAILWAY_INFERENCE_URL` + `/vision`); set
`NEXT_PUBLIC_VISION_URL` to point it somewhere else.

## Moving to cloud GPUs
Same image, no code change: run `docker compose up -d` (or the image alone with
`--gpus all`) on the GPU server, put it behind HTTPS, and set
`NEXT_PUBLIC_VISION_URL` in Vercel. Jobs and outputs persist on the `/data` volume.
For more than one GPU, swap the in-process queue in `app.py` for a shared queue
(Redis or a Supabase table) - each worker then pulls jobs.

## Settings (env)
`VISION_PROC_FPS` (30), `VISION_SEG_FPS` (15), `VISION_OUT_WIDTH` (1280),
`SEG_MODEL_SIZE` (small), `SEG_THRESHOLD` (0.4), `BALL_IMGSZ` (1280), `BALL_CONF` (0.2),
`BALL_BACKEND` (yolo, or tracknet), `BALL_TRACKNET_CONF` (0.4),
`VISION_UNLOAD_IDLE_S` (900, frees GPU memory when idle), `ALLOWED_MEDIA_HOSTS`.



## Local test without a GPU
`SEG_BACKEND=hog VISION_DEVICE=cpu python -m mv.run clip.mp4 --corners "[[x,y],...]"` runs
the whole pipeline with a crude OpenCV person detector (test only).
