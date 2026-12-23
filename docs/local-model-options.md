# PickleVision local AI: ball tracking, shot detection and heatmaps

*Research date: 20 Dec 2026. Target machine: Martin's laptop, RTX 4070 Laptop GPU (8 GB VRAM), CUDA.*

## How options were scored
I couldn't find the earlier chat-LLM research in this project, so I used these criteria (say if the original ones differed):

1. **Free and open source, licence safe for a paid product** (MIT / Apache 2.0 = green; GPL / AGPL = flagged).
2. **Runs fully local on 8 GB VRAM with CUDA** (no cloud fees).
3. **Published accuracy** on a real benchmark.
4. **Pretrained weights available** and code still usable today.
5. **Fit for pickleball** (small fast ball, side/back-court phone or CCTV camera), or easy to fine-tune with our own labelled frames.

## Recommended stack (best options)

| Job | Pick | Licence | Why | Backup |
|---|---|---|---|---|
| Ball tracking | **TrackNetV3** (+ InpaintNet) | MIT (code + weights) | Purpose-built for tiny fast balls; uses several frames at once and fills gaps where the ball is hidden; weights downloadable; ~347 GitHub stars, still maintained | **WASB** (MIT, strong multi-sport baseline, but last updated 2023) |
| Ball tracking (watch) | **TrackNetV5** (Dec 2025 paper) | Not confirmed | Best published accuracy: F1 0.986 vs 0.968 for TrackNetV2 on the tennis benchmark; ~114 FPS on a T4 | Adopt once code + weights are confirmed public |
| Per-frame ball detector (current pipeline) | **RF-DETR Small/Medium** run locally | Apache 2.0 | It is what PickleVision already uses through Roboflow; running it locally removes the per-video fee | Do **not** self-host RF-DETR Atto/Femto/Pico/XL/2XL: those need Roboflow Enterprise |
| Player detection + IDs | **YOLOX or RTMDet + ByteTrack** | Apache 2.0 / MIT | Commercial-safe, fast | — |
| Player pose (wrists, ankles) | **RTMPose via rtmlib** (ONNX Runtime GPU, no mmcv build pain) | RTMPose Apache 2.0 (check rtmlib repo licence) | ViTPose-level accuracy at 5-10x the speed | RTMO for crowded scenes |
| Hit and bounce events | **Rule fusion**: ball direction change + wrist near ball + audio "pop" | Our code | Works with no training data (pickleballOS uses this approach) | T-DEED event spotting (GPL-3.0, has a tennis model) |
| Shot type (dink, drive, drop, lob, serve, volley, overhead…) | **Skeleton-based classifier** trained on our clips (BST-style transformer, 2025) | Our model | No public pickleball shot dataset exists, so this has to be trained; ~30-50 labelled matches is a realistic start | VideoMAE fine-tune |
| Heatmaps | **Court homography + density map** (numpy / scipy / supervision) | Our code | Not a model: map player ankle points and ball bounce points onto the court, then draw a density map. PickleVision already has court calibration | — |

### Avoid for the paid product
- **Ultralytics YOLO (v8 / 11 / 26)**: AGPL-3.0. Using it in a closed commercial product needs a paid Ultralytics Enterprise licence.
- **OpenPose / AlphaPose**: non-commercial licences.
- **T-DEED**: GPL-3.0; fine for internal testing, risky to ship.

## Pickleball-specific projects worth borrowing from
- **pickleballOS** (MIT): single camera + NUC; classical ball tracking with 3D arc fitting, YOLOX + RTMPose players, homography court map, audio + pose hit detection. ~40 fps on an RTX 3060 Laptop. Thesis project, early stage, 0 stars.
- **racquet-sports-analyzer** (Hugging Face, MIT): includes pickleball with 11 shot types, but ball tracking is classical and shot types are zero-shot (no measured accuracy).
- **RacketVision** (MIT, AAAI 2026): TrackNetV3 ball + racket keypoints + trajectory prediction for tennis, badminton and table tennis. Good template for "where the next shot goes".
- **TrackNet-Pickleball** (AndrewDettor): TrackNet trained on pickleball video; not read in detail (GitHub fetch limit).
- Roboflow Universe has public pickleball ball datasets we can pull for fine-tuning, plus PickleVision's own `picklevision-pro/2` labels.

## Will it run on the RTX 4070 laptop?
Yes. All picks are small (TrackNetV3 ≈ 11-15M parameters; RTMPose-m and RTMDet-m are lightweight ONNX models), well inside 8 GB. Expect faster than real time for one 1080p video, but that is an estimate, not a measured result on this laptop. Suggested setup: Python 3.11, PyTorch with CUDA 12.x, onnxruntime-gpu, run models one after another rather than all in parallel to stay under 8 GB.

## Suggested build order
1. Local runner: RF-DETR (existing weights) + ByteTrack + RTMPose, output JSON that the current app already reads. Removes Roboflow costs immediately.
2. Swap ball tracking to TrackNetV3, fine-tuned on pickleball frames; compare against RF-DETR on 10 test rallies.
3. Hit/bounce detection by rule fusion, then heatmaps from homography.
4. Label clips and train the shot-type classifier.

## Sources
- TrackNetV3: https://github.com/qaz812345/TrackNetV3
- TrackNetV5 paper: https://arxiv.org/html/2512.02789
- WASB: https://github.com/nttcom/WASB-SBDT
- RF-DETR licences: https://roboflow.com/model-licenses/rf-detr
- RacketVision: https://github.com/OrcustD/RacketVision
- pickleballOS: https://github.com/Ovar9000/pickleballOS
- racquet-sports-analyzer: https://huggingface.co/Bot-Derpy/racquet-sports-analyzer
- Pose comparison: https://fullstackcv.github.io/playbook/pose/
- rtmlib: https://pypi.org/project/rtmlib/
- T-DEED: https://github.com/arturxe2/T-DEED
- BST stroke classifier: https://arxiv.org/abs/2502.21085
- Ultralytics licence: https://www.ultralytics.com/license
- Repo stars: https://relatedrepos.com/gh/qaz812345/TrackNetV3
