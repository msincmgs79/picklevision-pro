"""Ball and player finding for the analysis API, without Ultralytics.

Ball:    PickleVision's own tracker (TrackNetV3's network layout, MIT, see
         LICENSE-TrackNetV3; trained by us on our own footage). It looks at 8
         frames in a row plus a picture of the empty court, so it needs the
         video itself, not single frames.
Players: RF-DETR detection (Apache-2.0; Nano to Large are, XL and 2XL are not).

Copied next to main.py at build time; patches/replace_ultralytics.py makes main.py
call it.
"""
from __future__ import annotations

import logging
import os
import threading
from collections import OrderedDict

import cv2
import numpy as np
import torch
from torch import nn

log = logging.getLogger("detectors")

_dev = os.getenv("INFER_DEVICE", "cpu").strip().lower()
DEVICE = "cpu" if _dev == "cpu" else f"cuda:{_dev}" if _dev.isdigit() else _dev

BALL_MODEL_PATH = os.getenv("BALL_MODEL_PATH", "/models/tracknet-pv1.pt")
BALL_CONF = float(os.getenv("BALL_CONF", "0.5"))
BALL_BATCH = int(os.getenv("BALL_BATCH", "2"))

PERSON_MODEL_SIZE = os.getenv("PERSON_MODEL_SIZE", "small").strip().lower()
PERSON_WEIGHTS = os.getenv("PERSON_WEIGHTS", "")   # pinned file; empty = rfdetr downloads it
PERSON_CONF = float(os.getenv("PERSON_CONF", "0.4"))

SEQ = 8      # frames the ball model looks at together
SHIFT = 4    # each moment is looked at twice, in two groups this many frames apart
SPAN = SEQ + SHIFT   # frames read around each moment...
BEFORE = 6           # ...of which this many come before it
BRIDGE = 3   # ball not seen in the wanted frame: use the frames up to this far either side


# ---------------------------------------------------------------- ball ----
def _block(i, o, n):
    def cbr(a, b):
        return nn.Sequential(nn.Conv2d(a, b, 3, padding=1, bias=False), nn.BatchNorm2d(b), nn.ReLU(True))

    return nn.Sequential(cbr(i, o), *[cbr(o, o) for _ in range(n - 1)])


class TrackNet(nn.Module):
    """Same layers and names as vision-worker/mv/tracknet.py, so both load the same weights."""

    def __init__(self):
        super().__init__()
        self.d1, self.d2, self.d3, self.b = _block((SEQ + 1) * 3, 64, 2), _block(64, 128, 2), _block(128, 256, 3), _block(256, 512, 3)
        self.u1, self.u2, self.u3 = _block(768, 256, 3), _block(384, 128, 2), _block(192, 64, 2)
        self.p = nn.Conv2d(64, SEQ, 1)
        self.mp = nn.MaxPool2d(2)
        self.up = nn.Upsample(scale_factor=2)

    def forward(self, x):
        a = self.d1(x)
        b = self.d2(self.mp(a))
        c = self.d3(self.mp(b))
        x = self.b(self.mp(c))
        x = self.u1(torch.cat([self.up(x), c], 1))
        x = self.u2(torch.cat([self.up(x), b], 1))
        x = self.u3(torch.cat([self.up(x), a], 1))
        return self.p(x)


_ball_net = None
_ball_lock = threading.Lock()
_courts: OrderedDict = OrderedDict()   # (inode, size) -> empty-court picture


def load_ball_model():
    global _ball_net
    with _ball_lock:
        if _ball_net is None:
            sd = torch.load(BALL_MODEL_PATH, map_location="cpu", weights_only=True)
            net = TrackNet()
            net.load_state_dict(sd.get("net", sd))
            _ball_net = net.to(DEVICE).eval()
            log.info("ball model loaded: %s on %s", BALL_MODEL_PATH, DEVICE)
    return _ball_net


def _empty_court(path, size):
    """Median of 61 frames spread over the video: players and ball vanish."""
    st = os.stat(path)
    key = (st.st_dev, st.st_ino, st.st_size)   # analyses of one match share the cached file
    if st.st_ino and key in _courts:
        _courts.move_to_end(key)
        return _courts[key]
    cap = cv2.VideoCapture(path)
    shots = []
    for k in np.linspace(0, max(0, int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) - 2), 61).astype(int):
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(k))
        ok, f = cap.read()
        if ok:
            shots.append(cv2.resize(f, size, interpolation=cv2.INTER_AREA))
    cap.release()
    if not shots:
        raise RuntimeError("Could not read the video.")
    _courts[key] = np.median(np.stack(shots), 0).astype(np.uint8)
    while len(_courts) > 8:
        _courts.popitem(last=False)
    return _courts[key]


def _best(p):
    """Strongest spot in one heat map -> (x, y, confidence) in heat-map pixels, or None."""
    v, i = p.flatten().max(0)
    v = float(v)
    if v < BALL_CONF:
        return None
    y, x = divmod(int(i), p.shape[1])
    y0, x0 = max(0, y - 5), max(0, x - 5)
    r = p[y0:y + 6, x0:x + 6]
    r = r * (r > 0.5 * v)
    t = r.sum()
    gy = torch.arange(r.shape[0], device=r.device)[:, None]
    gx = torch.arange(r.shape[1], device=r.device)[None]
    return x0 + float((r * gx).sum() / t), y0 + float((r * gy).sum() / t), v


def _near_court(corners, max_ft, size, fx, fy):
    """1 where a spot in the heat map lies within max_ft of the court (seen as a spot on
    the ground), 0 elsewhere. Same rule main.py uses to throw points away afterwards;
    using it first means a logo on the wall can't hide the real ball."""
    H = cv2.getPerspectiveTransform(np.float32(corners), np.float32([[0, 0], [20, 0], [20, 44], [0, 44]]))
    x, y = np.meshgrid((np.arange(size[0]) + 0.5) * fx - 0.5, (np.arange(size[1]) + 0.5) * fy - 0.5)
    g = cv2.perspectiveTransform(np.stack([x, y], -1).reshape(1, -1, 2).astype(np.float32), H)[0]
    off = np.hypot(np.maximum(0, np.maximum(-g[:, 0], g[:, 0] - 20)), np.maximum(0, np.maximum(-g[:, 1], g[:, 1] - 44)))
    return torch.from_numpy((off <= max_ft).reshape(size[1], size[0]).astype(np.float32)).to(DEVICE)


def _at(maps, pos):
    """Ball in frame `pos` of a run of heat maps. A fast ball is often blurred away in one
    frame but clear just before and after it, so then its place is read off the line between."""
    b = _best(maps[pos])
    if b:
        return b
    a = next(((i, q) for i in range(pos - 1, max(-1, pos - BRIDGE - 1), -1) if (q := _best(maps[i]))), None)
    c = next(((i, q) for i in range(pos + 1, min(len(maps), pos + BRIDGE + 1)) if (q := _best(maps[i]))), None)
    if not a or not c:
        return None
    (i, p), (j, q) = a, c
    if np.hypot(q[0] - p[0], q[1] - p[1]) > 40 * (j - i):   # faster than any shot: two different things
        return None
    f = (pos - i) / (j - i)
    return p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1]), min(p[2], q[2])


@torch.no_grad()
def find_ball(path, step, max_samples, start_sec=0.0, end_sec=None, corners=None, max_ft=18.0):
    """Ball position on every `step`-th frame from start_sec, at most max_samples of them.
    With the 4 court corners given, only spots within max_ft of the court count.

    Returns (samples, w, h); samples = [(frame index since start_sec, seconds,
    (x, y, conf) or None)]. Only the frames the model needs are decoded, and at
    most a few are held in memory, however long the video is.
    """
    net = load_ball_model()
    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        raise ValueError("Cannot open video file")
    try:
        w, h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        gap = max(1, int(round(fps / 30.0)))   # the model was trained on 30 frames a second
        if start_sec > 0:
            cap.set(cv2.CAP_PROP_POS_MSEC, start_sec * 1000.0)
        size = None
        court = None
        near = None
        frames: dict = {}     # frame index -> small frame
        times: dict = {}
        waiting: list = []    # (sample index, its SPAN frame indexes)
        batch: list = []
        out: list = []
        nxt = idx = 0

        def run():
            if not batch:
                return
            x = np.stack([np.concatenate([court, *fs[s:s + SEQ]], axis=2) for _, _, fs in batch for s in (0, SHIFT)])
            x = torch.from_numpy(x).to(DEVICE).permute(0, 3, 1, 2).float() / 255
            with _ball_lock, torch.autocast("cuda", enabled=DEVICE.startswith("cuda")):
                z = net(x)
            z = torch.sigmoid(z.float())
            fx, fy = w / size[0], h / size[1]
            if near is not None:
                z = z * near
            for n, (k, pos, _) in enumerate(batch):
                first, second = z[2 * n], z[2 * n + 1]
                maps = torch.cat([first[:SHIFT], (first[SHIFT:] + second[:-SHIFT]) / 2, second[-SHIFT:]])
                b = _at(maps, pos)
                out.append((k, times.pop(k), b and ((b[0] + 0.5) * fx - 0.5, (b[1] + 0.5) * fy - 0.5, b[2])))
            batch.clear()

        def ready(sample):
            k, need = sample
            got = [frames[j] for j in need if j in frames]
            got += [got[-1]] * (SPAN - len(got))   # the video ended: hold the last frame
            batch.append((k, need.index(k), got))
            if len(batch) >= BALL_BATCH:
                run()

        ended = False
        while len(out) + len(batch) < max_samples:
            # the window for sample k starts BEFORE frames earlier, or at the start of the video
            while not ended and nxt < max_samples * step and max(nxt % gap, nxt - BEFORE * gap) <= idx:
                a = max(nxt % gap, nxt - BEFORE * gap)
                waiting.append((nxt, [a + i * gap for i in range(SPAN)]))
                nxt += step
            if not cap.grab():
                break
            t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000.0
            if any(idx in need for _, need in waiting):
                ok, f = cap.retrieve()
                if ok and f is not None:
                    if size is None:
                        h, w = f.shape[:2]
                        size = (768, 432) if w > h else (432, 768)
                        court = _empty_court(path, size)
                        if corners is not None:
                            try:
                                near = _near_court(corners, max_ft, size, w / size[0], h / size[1])
                            except (cv2.error, ValueError, TypeError) as e:
                                log.warning("bad corners, ignoring: %s", e)
                    frames[idx] = cv2.resize(f, size, interpolation=cv2.INTER_AREA)
                    if any(idx == k for k, _ in waiting):
                        if end_sec is not None and t > end_sec:
                            ended = True
                        else:
                            times[idx] = t
            while waiting and waiting[0][1][-1] <= idx:
                s = waiting.pop(0)
                if s[0] in times:
                    ready(s)
            low = waiting[0][1][0] if waiting else idx + 1
            for j in [j for j in frames if j < low]:
                del frames[j]
            idx += 1
            if ended and not any(k in times for k, _ in waiting):
                break
        for s in waiting:
            if s[0] in times and len(out) + len(batch) < max_samples:
                ready(s)
        run()
        return out, w, h
    finally:
        cap.release()


# ------------------------------------------------------------- players ----
_person_model = None
_person_lock = threading.Lock()


def _load_person_model():
    global _person_model
    if _person_model is None:
        import rfdetr

        cls = {"nano": rfdetr.RFDETRNano, "small": rfdetr.RFDETRSmall,
               "medium": rfdetr.RFDETRMedium, "large": rfdetr.RFDETRLarge}[PERSON_MODEL_SIZE]
        kw = {"pretrain_weights": PERSON_WEIGHTS} if PERSON_WEIGHTS else {}
        _person_model = cls(device=DEVICE.split(":")[0], **kw)
        log.info("player model loaded: rf-detr %s on %s", PERSON_MODEL_SIZE, DEVICE)
    return _person_model


def find_people(frame):
    """Everyone in the picture: [{fx, fy, boxh, conf}], foot = bottom centre of the box."""
    with _person_lock:   # one shared model; callers use several threads
        det = _load_person_model().predict(frame[:, :, ::-1].copy(), threshold=PERSON_CONF)
    out = []
    for (x1, y1, x2, y2), c, k in zip(det.xyxy, det.confidence, det.class_id):
        if int(k) == 1:   # COCO "person"
            out.append({"fx": float(x1 + x2) / 2.0, "fy": float(y2), "boxh": float(y2 - y1), "conf": float(c)})
    return out
