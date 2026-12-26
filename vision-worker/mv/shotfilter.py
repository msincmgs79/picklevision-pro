"""Leaves hits out of the shot list when a small video model is sure nobody played the ball there
(the ball passing someone, a player walking, handing over a ball).

Off unless SHOT_FILTER=on. It runs after the rallies, points and score are worked out, so those never
change, and it never removes a serve, a return or the first shot of a rally. It is an extra: if the model
file is missing, the graphics card is full or anything else goes wrong, every hit is kept and the reason
is logged.
"""
from __future__ import annotations

import logging
import os
import time
from collections import Counter, defaultdict

import cv2
import numpy as np

from . import camera
from .court import NET_Y

log = logging.getLogger("mv.shotfilter")

CLIP_S = np.linspace(-0.5, 0.5, 16)  # 16 pictures, half a second either side of the hit
CLIP_PX = 288
NET_PX = 224
BATCH = 8
NOT_A_SHOT = 6
KEEP_BLOCKS = 3  # the last blocks of the network are retrained; the ones before are shared


def enabled() -> bool:
    return os.getenv("SHOT_FILTER", "off").strip().lower() in ("1", "on", "true", "yes")


def camera_ok(corners, width, height) -> bool:
    """Only cameras behind a corner of the court or straight behind it have been shown to be good enough.
    Side-on, high or unknown: the filter stays off. SHOT_FILTER_CAMERAS lists the ones to use it for
    ("corner,straight", or just "corner"); "all" skips this check (tests only)."""
    use = {x.strip() for x in os.getenv("SHOT_FILTER_CAMERAS", "corner,straight").lower().split(",")}
    if "all" in use:
        return True
    try:
        v = camera.view(corners, width, height)
    except Exception:  # noqa: BLE001 - not knowing means off, and the match goes on
        log.exception("camera position failed")
        v = "unknown"
    ok = v in use & {"corner", "straight"}
    if not ok:
        log.info("shot filter not used: camera is %s", v)
    return ok


def model_path() -> str:
    return os.getenv("SHOT_FILTER_MODEL", "/models/shotfilter-2.pt")


def apply(path, info, fps, hits, rallies, ball):
    """The hits to show and a short note for the timeline's meta. Never raises."""
    t0 = time.time()
    try:
        drop, checked, name = not_shots(path, info, fps, hits, ball)
        kept = [h for i, h in enumerate(hits) if i not in drop]
        left = Counter(h["rally"] for h in kept)
        shots = [left[r["n"]] for r in rallies]
        for r, n in zip(rallies, shots):
            r["shots"] = n
        note = {"used": True, "model": name, "checked": checked, "removed": len(drop),
                "seconds": round(time.time() - t0, 1)}
        log.info("shot filter: %s", note)
        return kept, note
    except Exception as e:  # noqa: BLE001 - the match matters more than this step
        log.exception("shot filter failed, all hits kept")
        return hits, {"used": False, "reason": type(e).__name__, "seconds": round(time.time() - t0, 1)}


def not_shots(path, info, fps, hits, ball):
    """(positions in `hits` to leave out, number of hits checked, model name)."""
    todo = [i for i, h in enumerate(hits) if h["type"] not in ("Serve", "Return")]
    if not todo:
        return set(), 0, None
    p = model_path()
    if not os.path.isfile(p):
        raise FileNotFoundError(f"shot filter model not found: {p}")
    with _Model(p) as m:
        feats = m.scale(np.array([features(hits, i, ball, fps) for i in todo], float))
        out = [m(x, feats[a:a + len(x)]) for a, x in batches(path, info["fps"], fps, [hits[i] for i in todo])]
        p_none = m.not_a_shot(np.concatenate(out))
        drop = {i for i, q in zip(todo, p_none) if hits[i]["idx"] != 0 and q > m.cfg["threshold"]}
        return drop, len(todo), m.cfg["name"]


def features(hits, i, ball, fps):
    """The ball's path and the shots around this one, in the order the model was trained with."""
    a, nan = hits[i], np.nan
    r = [h for h in hits if h["rally"] == a["rally"]]
    j = next(n for n, h in enumerate(r) if h is a)
    nx, pv = (r[j + 1] if j + 1 < len(r) else None), (r[j - 1] if j else None)
    x1, y1, x2, y2 = (float(v) for v in a["o"].box)
    bh, k, y = y2 - y1, int(a["k"]), float(a["y"])

    def seen(s, e):
        z = ball[max(0, k + int(s * fps)):max(0, k + int(e * fps))]
        return z[~np.isnan(z).any(1)]

    def court(h):
        return float(h["o"].court[0]), float(h["o"].court[1])

    def far(h):
        return court(h)[1] < NET_Y

    def around(h):
        if h is None:
            return nan, nan, nan, False
        dt = abs(h["k"] / fps - a["k"] / fps)
        d = float(np.hypot(court(h)[0] - court(a)[0], court(h)[1] - court(a)[1]))
        return dt, d / max(dt, 0.05), abs(court(h)[1] - NET_Y), far(h) == far(a)

    def speed(z):  # body heights a second
        return float(np.linalg.norm(z[-1] - z[0]) / (len(z) / fps) / bh) if len(z) >= 3 else nan

    nxdt, nxv, nxdn, nxsame = around(nx)
    pvdt, pvv, pvdn, pvsame = around(pv)
    after, soon, before, close = seen(0, min(nxdt, 1.2) if nx else 1.0), seen(0, 0.3), seen(-0.3, 0), seen(-0.25, 0.05)
    end_y = float(nx["y"]) if nx else (after[-1][1] if len(after) else y)
    top = after[:, 1].min() if len(after) else nan
    return [
        abs(court(a)[1] - NET_Y), (y - y1) / bh, speed(soon), speed(before),
        (y - top) / bh, (min(y, end_y) - top) / bh,
        nxdt, nxv, nxdn, pvdt, pvv, pvdn,
        float((before[-1][1] - before[0][1]) / bh) if len(before) >= 2 else nan,
        len(seen(-0.3, 0.3)) / (0.6 * fps),
        (close[:, 1].max() - close[:, 1].min()) / bh if len(close) else nan,
        float(np.argmin(after[:, 1]) / max(1, len(after) - 1)) if len(after) else nan,
        abs(court(a)[0] - 10), nxsame, pvsame, nx is None, far(a),
    ]


def batches(path, src_fps, fps, hits):
    """Yields (first position, clips) in the order of `hits`, a few clips at a time to save memory.

    The video is read straight through and its frames counted, as the rest of the worker does: jumping
    to a time lands on the wrong frame in some videos.
    """
    want, shape, last = defaultdict(list), [], []
    for i, h in enumerate(hits):
        x0, y0, x1, y1 = (float(v) for v in h["o"].box)
        s = max((y1 - y0) * 1.8, (x1 - x0) * 1.8)
        cx, cy, z = (x0 + x1) / 2, (y0 + y1) / 2 - 0.1 * (y1 - y0), CLIP_PX / s
        half = CLIP_PX / 2
        shape.append((np.array([[z, 0, half - z * cx], [0, z, half - z * cy]]),
                      cv2.INTER_AREA if z < 1 else cv2.INTER_CUBIC))
        frames = [max(0, int(round((h["k"] / fps + d) * src_fps))) for d in CLIP_S]
        for n, q in enumerate(frames):
            want[q].append((i, n))
        last.append(max(frames))
    cap = cv2.VideoCapture(path)
    clips, start, img = {}, 0, None
    try:
        for q in range(max(want) + 1):
            ok = cap.grab()
            if q in want:
                if ok:
                    ok, frame = cap.retrieve()
                    if not ok:
                        raise RuntimeError("a frame could not be read")
                    img = frame
                if img is None:
                    raise RuntimeError("the video could not be read")
                for i, n in want[q]:  # past the end of the video: its last picture
                    if i not in clips:
                        clips[i] = np.zeros((len(CLIP_S), CLIP_PX, CLIP_PX, 3), np.uint8)
                    clips[i][n] = cv2.warpAffine(img, shape[i][0], (CLIP_PX, CLIP_PX), flags=shape[i][1])
            while start < len(hits) and q >= max(last[start:start + BATCH]):
                ids = range(start, min(start + BATCH, len(hits)))
                yield start, np.stack([clips.pop(i) for i in ids])
                start = ids[-1] + 1
    finally:
        cap.release()


class _Model:
    """Five small networks sharing their first layers. On the graphics card only inside `with`."""

    def __init__(self, path):
        import torch  # noqa: WPS433

        self.torch, self.path = torch, path
        want = os.getenv("VISION_DEVICE", "cuda")
        self.device = "cuda" if want.startswith("cuda") and torch.cuda.is_available() else "cpu"

    def __enter__(self):
        torch = self.torch
        if self.device == "cuda":
            # A full card can spill into slow shared memory instead of failing, so look first.
            torch.cuda.empty_cache()
            free = torch.cuda.mem_get_info()[0] / 2 ** 20
            need = float(os.getenv("SHOT_FILTER_MIN_FREE_MB", "1200"))
            if free < need:
                raise MemoryError(f"graphics card has {free:.0f} MB free, the shot filter needs {need:.0f}")
        try:
            f = torch.load(self.path, map_location="cpu", weights_only=True)
            self.cfg = f["cfg"]
            self.trunk, self.tails = _nets(f, self.device)
        except BaseException:
            self.__exit__()
            raise
        return self

    def __exit__(self, *_):
        self.trunk = self.tails = None
        if self.device == "cuda":
            self.torch.cuda.empty_cache()

    def scale(self, x):
        c = {k: np.array(self.cfg[k]) for k in ("med", "lo", "hi", "mu", "sd")}
        x = (np.clip(np.where(np.isnan(x), c["med"], x), c["lo"], c["hi"]) - c["mu"]) / c["sd"]
        return self.torch.from_numpy(x).float().to(self.device)

    def __call__(self, clips, feats):
        """Chance of each class: (networks, clips, classes)."""
        torch = self.torch
        with torch.no_grad(), torch.autocast(self.device, torch.float16, enabled=self.device == "cuda"):
            x = torch.from_numpy(clips).to(self.device).permute(0, 4, 1, 2, 3).float() / 255
            n, c, t, h, w = x.shape
            x = x[:, [2, 1, 0]].transpose(1, 2).reshape(n * t, c, h, w)
            x = torch.nn.functional.interpolate(x, (NET_PX, NET_PX), mode="bilinear", antialias=True)
            x = self.trunk(x.view(n, t, c, NET_PX, NET_PX).transpose(1, 2))
            return torch.stack([torch.softmax(m(x, feats).float(), 1) for m in self.tails], 1).cpu().numpy()

    def not_a_shot(self, p):
        """Average the networks, then allow for this camera: from an unusual height every score
        leans the same way, so part of the match's own average is taken off."""
        s = np.log(p.mean(1) + 1e-9)
        s = s - self.cfg["correction"] * (s.mean(0) - np.array(self.cfg["ref"]))
        return np.exp(s - np.logaddexp.reduce(s, -1, keepdims=True))[:, NOT_A_SHOT]


def _nets(f, device):
    import torch  # noqa: WPS433
    from torch import nn

    from .movinet import OUT_CHANNELS, blocks, first_conv, last_conv

    class Tail(nn.Module):
        def __init__(self, extra, classes):
            super().__init__()
            self.b = nn.ModuleList(blocks()[-KEEP_BLOCKS:])
            self.c = last_conv()
            self.head = nn.Sequential(nn.Dropout(0.4), nn.Linear(OUT_CHANNELS + extra, classes))

        def forward(self, x, feats):
            for b in self.b:
                x = b(x)
            x = nn.functional.adaptive_avg_pool3d(self.c(x), 1).flatten(1)
            return self.head(torch.cat([x, feats], 1))

    trunk = nn.Sequential(first_conv(), *blocks()[:-KEEP_BLOCKS])
    trunk.load_state_dict(f["trunk"])
    tails = []
    for state in f["tails"]:
        t = Tail(len(f["cfg"]["med"]), len(f["cfg"]["classes"]))
        t.load_state_dict(state)
        tails.append(t.to(device).eval())
    return trunk.to(device).eval(), tails
