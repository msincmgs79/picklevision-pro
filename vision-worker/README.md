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
| Ball | PickleVision clean tracker, round 3 (`tracknet-clean3a.pt`): TrackNetV3 layout, started from the original MIT checkpoint and trained only on our own hand-checked marks (no YOLO/Ultralytics data); weights are not in git, `BALL_MODEL` points at them. The job stops with an error if the ball model name does not start with `tracknet`, because the held-ball, play and rally steps depend on it | MIT (`mv/LICENSE-TrackNetV3`), our training |
| False hits | MoViNet-A2 layout and starting weights, trained on our footage (`mv/shotfilter.py`); weights are not in git, `SHOT_FILTER_MODEL` points at them | code MIT (`mv/LICENSE-MoViNet-pytorch`), Google's weights Apache-2.0 (`mv/LICENSE-MoViNet`), our training |
| Hits, rallies, shot types | Rules in `mv/events.py`; when a rally is on: a small model over players and ball in `mv/play.py` | ours |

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
`SEG_MODEL_SIZE` (small), `SEG_THRESHOLD` (0.4),
`BALL_TRACKNET_CONF` (0.25),
`VISION_UNLOAD_IDLE_S` (900, frees GPU memory when idle), `ALLOWED_MEDIA_HOSTS`,
`VISION_SCORE` (0; 1 adds the estimated score below).

## Shot filter
`docker-compose.yml` turns it on (`SHOT_FILTER=off` turns it off; the code alone defaults to off).
A small video model looks at each hit and leaves out the ones where it is sure nobody
played the ball. It runs after rallies, points and the score are worked out, so those never change. Serves,
returns and the first shot of a rally always stay. Every shot count (points, players, teams, shots panel,
activity graph) comes from the filtered list. `meta.shotFilter` in the timeline says what it did.
It is used only when the camera stands behind a corner of the court or straight behind it, no higher than 8 ft
(`mv/camera.py` works that out from the court corners). Side-on, high or unknown: the result is the same as
with the filter off. `SHOT_FILTER_CAMERAS` lists the positions (`corner,straight`); `corner` leaves out
straight behind, `all` skips the check (tests only).
If the model file is missing, less than `SHOT_FILTER_MIN_FREE_MB` (1200) is free on the graphics card, or
anything else goes wrong, all hits are kept and the reason is logged. It needs no extra package.

## Partner names
Partners who cross can take each other's name in tracking partway through a match. `mv/partners.py`
compares the two partners' clothes at the same moment, about every 0.4 s (so light and court end cancel out),
and puts the names back where the difference turns round. Partners dressed too much alike are left as they
were. It runs last, after rallies, shots and the score, so it changes only whose name is on shots, distance,
speed and the player photo. The score keeps its own check. `meta.namesPutRight` gives the seconds put right
per pair; if anything goes wrong the names are left as they were and the reason is logged. No extra package.

## Estimated score (off by default)
With `VISION_SCORE=1` the timeline gets a `score` entry (`mv/scoring.py`): doubles with side-out
scoring, worked out from who serves next and from where. `shown` says whether the app may show it
and `reason` why not: `camera_angle` (not filmed from behind the court), `low_confidence`,
`too_few_points`, `not_doubles`, `no_ball`, `several_games` or `error`. When it is hidden, `final`
and `points` are empty. It counts from the start of the video. Games are to 11, win by 2: when the video
runs on after the last point, a score that finishes the game is preferred.
When the video stops right after a rally on game point, the server is taken to have won it unless the clues say otherwise.
`finished` is true when the score shown ends a game. Rally scoring is not supported.



## Local test without a GPU
`SEG_BACKEND=hog VISION_DEVICE=cpu BALL_MODEL=tracknet-clean3a.pt python -m mv.run clip.mp4 --corners "[[x,y],...]"` runs
the whole pipeline with a crude OpenCV person detector (test only).
