"""Pass 1: run the models over the video and keep compact per-frame results.

Nothing heavy is kept in memory: per person we keep a simplified outline
polygon (not the mask), the foot point, and an appearance histogram.
"""
from __future__ import annotations

import logging
import os
from dataclasses import dataclass, field

import cv2
import numpy as np
import supervision as sv
from trackers import ByteTrackTracker

from .court import Court, on_court
from .partners import looks, sample_step
from .models import BallDetector, FarZoom, PersonSegmenter
from .video import FrameReader

log = logging.getLogger("mv.analyze")

PROC_FPS = float(os.getenv("VISION_PROC_FPS", "30"))   # ball + timeline rate (capped by source)
SEG_FPS = float(os.getenv("VISION_SEG_FPS", "15"))     # people/outline rate
# Second, zoomed look at the far half: "auto" = only in videos where the far players are
# often missed, "1" = always, "0" = never.
FAR_ZOOM = os.getenv("VISION_FAR_ZOOM", "auto").lower()
BATCH = int(os.getenv("VISION_BATCH", "8"))


@dataclass
class Obs:
    k: int                 # processed-frame index
    tid: int               # tracker id
    box: np.ndarray        # x1 y1 x2 y2
    foot: tuple            # image px
    court: tuple           # feet
    conf: float
    contour: np.ndarray | None  # int16 Nx2
    look: np.ndarray | None = None  # clothing colours, every 0.4 s (see partners.py)


@dataclass
class TrackInfo:
    tid: int
    hists: list = field(default_factory=list)
    best_crop: np.ndarray | None = None
    best_score: float = 0.0
    best_k: int = -1
    n: int = 0
    n_on: int = 0


@dataclass
class Pass1:
    proc_fps: float
    seg_every: int
    n_frames: int
    width: int
    height: int
    obs: list            # list[Obs]
    tracks: dict         # tid -> TrackInfo
    ball: list           # per processed frame: list of (x, y, conf) candidates, best first
    seg_name: str
    ball_name: str


def _appearance(frame, mask_crop, box):
    H, W = frame.shape[:2]
    x1, y1, x2, y2 = np.clip(box, [0, 0, 0, 0], [W - 1, H - 1, W - 1, H - 1]).astype(int)
    crop = frame[y1:y2 + 1, x1:x2 + 1]
    if crop.size == 0 or crop.shape[0] < 8:
        return None
    if mask_crop is not None and mask_crop.shape[:2] != crop.shape[:2]:
        mask_crop = None
    h = crop.shape[0]
    top = slice(int(h * 0.12), int(h * 0.62))  # torso + shorts, skip head and feet
    c = crop[top]
    m = mask_crop[top].astype(np.uint8) if mask_crop is not None else None
    if m is not None and m.sum() < 30:
        return None
    hsv = cv2.cvtColor(c, cv2.COLOR_BGR2HSV)
    hist = cv2.calcHist([hsv], [0, 1, 2], m, [12, 4, 4], [0, 180, 0, 256, 0, 256]).flatten()
    s = hist.sum()
    return hist / s if s > 0 else None


def _outline_and_foot(mask_full, box, W, H):
    x1, y1, x2, y2 = np.clip(box, [0, 0, 0, 0], [W - 1, H - 1, W - 1, H - 1]).astype(int)
    if x2 <= x1 + 2 or y2 <= y1 + 2:
        return None, ((x1 + x2) / 2, y2), None
    if mask_full is None:
        return None, ((x1 + x2) / 2, float(y2)), None
    mc = mask_full[y1:y2 + 1, x1:x2 + 1]
    ys, xs = np.nonzero(mc)
    if len(ys) < 20:
        return None, ((x1 + x2) / 2, float(y2)), mc
    ymax = ys.max()
    low = ys >= ymax - max(2, int((y2 - y1) * 0.06))
    foot = (float(np.median(xs[low]) + x1), float(ymax + y1))
    cs, _ = cv2.findContours(mc.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not cs:
        return None, foot, mc
    c = max(cs, key=cv2.contourArea)
    c = cv2.approxPolyDP(c, 1.2, True).reshape(-1, 2)
    c = (c + [x1, y1]).astype(np.int16)
    return c, foot, mc


FAR_PAIR_MIN = 0.5


def _sample_feet(path, segmenter, court, W, H, samples=96):
    """Where people stand (court feet) in moments spread over the video: one array per moment."""
    cap = cv2.VideoCapture(path)
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    seen, buf = [], []

    def flush():
        for frame_people in segmenter(buf) if buf else []:
            feet = [_outline_and_foot(p.mask, p.box, W, H)[1] for p in frame_people]
            seen.append(court.to_court(feet) if feet else np.zeros((0, 2), np.float32))
        buf.clear()

    for i in range(samples):
        cap.set(cv2.CAP_PROP_POS_FRAMES, int((i + 0.5) * total / samples))
        ok, frame = cap.read()
        if ok:
            buf.append(frame)
        if len(buf) >= BATCH:
            flush()
    flush()
    cap.release()
    return seen


def _far_pair_seen(feet):
    """How often (0-1) the person model sees two people on the far half of the court.
    Where it already does, a second look at the far half finds nobody new and only adds noise."""
    share = float(np.mean([sum(-1 <= x <= 21 and -4 <= y <= 22 for x, y in at) >= 2 for at in feet])) if feet else 1.0
    log.info("two far players seen in %.0f%% of %d sampled moments", 100 * share, len(feet))
    return share


MISFIT_MAX = 0.15
MISFIT = ("The court corners don't match where the players are. On the match page, press Recalibrate and "
          "tap the 4 corners of the court they are playing on, then start Match Vision again.")


def check_corners(corners, W, H, feet):
    """Stop instead of making a bad video when the tapped court can't be right.
    With correct corners someone was seen on both halves in 30-100% of moments (23 matches);
    with the court drawn too high, too low or off to one side, mostly in under 15%."""
    if any(not (-2 <= x <= W + 2 and -2 <= y <= H + 2) for x, y in corners):
        log.warning("corners %s are outside the %dx%d picture", corners, W, H)
        raise ValueError(MISFIT)
    both = [any(-2 <= x <= 22 and -8 <= y <= 22 for x, y in at) and any(-2 <= x <= 22 and 22 < y <= 52 for x, y in at)
            for at in feet]
    share = float(np.mean(both)) if both else 1.0
    log.info("players on both halves of the court in %.0f%% of moments", 100 * share)
    if share < MISFIT_MAX:
        raise ValueError(MISFIT)


def run_pass1(path: str, info: dict, corners, progress=None, segmenter=None, ball_det=None) -> Pass1:
    src_fps = info["fps"]
    reader = FrameReader(path, src_fps, min(PROC_FPS, src_fps))
    proc_fps = reader.fps
    seg_every = max(1, round(proc_fps / min(SEG_FPS, proc_fps)))
    look_every = sample_step(proc_fps, seg_every)
    W, H = info["width"], info["height"]
    court = Court(corners)
    segmenter = segmenter or PersonSegmenter()
    feet = _sample_feet(path, segmenter, court, W, H)
    check_corners(corners, W, H, feet)
    if FAR_ZOOM == "1" or (FAR_ZOOM == "auto" and _far_pair_seen(feet) < FAR_PAIR_MIN):
        segmenter = FarZoom(segmenter, court, W, H)
        log.info("far players often missed: looking at the far half twice")
    ball_det = ball_det or BallDetector()
    tracker = ByteTrackTracker(frame_rate=proc_fps / seg_every, lost_track_buffer=45,
                               track_activation_threshold=0.3, high_conf_det_threshold=0.5,
                               minimum_consecutive_frames=2)
    total = max(1, int(info["frames"] / reader.step))
    share = 0.75  # of this stage's progress bar; the ball tracker's own pass is the rest

    obs: list[Obs] = []
    tracks: dict[int, TrackInfo] = {}
    buf: list = []

    def flush():
        if not buf:
            return
        frames = [f for _, f in buf]
        seg_idx = [i for i, (k, _) in enumerate(buf) if k % seg_every == 0]
        if seg_idx:
            people_lists = segmenter([frames[i] for i in seg_idx])
            for i, people in zip(seg_idx, people_lists):
                k, frame = buf[i]
                _handle_people(k, frame, people)
        buf.clear()

    def _handle_people(k, frame, people):
        if not people:
            dets = sv.Detections.empty()
        else:
            dets = sv.Detections(
                xyxy=np.stack([p.box for p in people]).astype(np.float32),
                confidence=np.array([p.conf for p in people], np.float32),
                class_id=np.zeros(len(people), int),
                mask=np.stack([p.mask for p in people]) if all(p.mask is not None for p in people) else None,
            )
        dets = tracker.update(dets)
        for j in range(len(dets)):
            tid = int(dets.tracker_id[j])
            if tid < 0:
                continue
            box = dets.xyxy[j]
            mfull = dets.mask[j] if dets.mask is not None else None
            contour, foot, mcrop = _outline_and_foot(mfull, box, W, H)
            cx, cy = court.to_court([foot])[0]
            ti = tracks.setdefault(tid, TrackInfo(tid))
            ti.n += 1
            inside = on_court(float(cx), float(cy))
            if inside:
                ti.n_on += 1
            obs.append(Obs(k, tid, box.copy(), foot, (float(cx), float(cy)), float(dets.confidence[j]), contour,
                           looks(frame, box) if k % look_every == 0 else None))
            if inside and ti.n % 4 == 1:
                h = _appearance(frame, mcrop, box)
                if h is not None:
                    ti.hists.append(h)
            # Player-card photo: biggest confident on-court view.
            area = (box[2] - box[0]) * (box[3] - box[1])
            score = area * float(dets.confidence[j])
            if inside and score > ti.best_score and ti.n % 3 == 1:
                x1, y1, x2, y2 = np.clip(box, [0, 0, 0, 0], [W - 1, H - 1, W - 1, H - 1]).astype(int)
                if x2 - x1 > 8 and y2 - y1 > 16:
                    ti.best_crop = frame[y1:y2, x1:x2].copy()
                    ti.best_score = score
                    ti.best_k = k

    n = 0
    for k, _t, frame in reader:
        buf.append((k, frame))
        n = k + 1
        if len(buf) >= BATCH:
            flush()
            if progress and n % 30 == 0:
                progress(share * min(1.0, n / total))
    flush()
    ball = ball_det.tracker(path, src_fps, min(PROC_FPS, src_fps), n,
                            (lambda f: progress(share + (1 - share) * f)) if progress else None)
    if progress:
        progress(1.0)
    return Pass1(proc_fps, seg_every, n, W, H, obs, tracks, ball, segmenter.name, ball_det.name)
