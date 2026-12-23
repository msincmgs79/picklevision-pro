"""PickleVision ball tracker: TrackNetV3's network layout (MIT, see LICENSE-TrackNetV3),
trained by us on our own footage.

It looks at 8 frames in a row plus a picture of the empty court (the median of 61 frames
spread over the video) and gives one heat map per frame. Overlapping groups are averaged.
Output has the same form as BallDetector: up to 5 (x, y, confidence) per processed frame.
"""
from __future__ import annotations

import queue
import threading

import cv2
import numpy as np
import torch
from torch import nn

from .video import FrameReader

SEQ = 8        # frames per group
STRIDE = 4     # a new group starts every 4 frames
GROUPS = 2     # groups per GPU call


def _block(i, o, n):
    def cbr(a, b):
        return nn.Sequential(nn.Conv2d(a, b, 3, padding=1, bias=False), nn.BatchNorm2d(b), nn.ReLU(True))

    return nn.Sequential(cbr(i, o), *[cbr(o, o) for _ in range(n - 1)])


class TrackNet(nn.Module):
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


class BallTracker:
    def __init__(self, weights: str, conf: float = 0.4, device: str = "cuda"):
        self.device = device
        self.conf = conf
        sd = torch.load(weights, map_location="cpu", weights_only=True)
        self.net = TrackNet()
        self.net.load_state_dict(sd.get("net", sd))
        self.net.to(device).eval()

    def _background(self, path, size):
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
        return self._tensor(np.median(np.stack(shots), 0).astype(np.uint8))

    def _tensor(self, img):
        return torch.from_numpy(img).to(self.device, non_blocking=True).permute(2, 0, 1).float() / 255

    def _candidates(self, p, fx, fy):
        top = nn.functional.max_pool2d(p[None, None], 15, 1, 7)[0, 0]
        ys, xs = torch.where((p == top) & (p >= self.conf))
        s = p[ys, xs]
        order = torch.argsort(-s)[:8]
        found = []
        for y, x, v in zip(ys[order].tolist(), xs[order].tolist(), s[order].tolist()):
            if any(abs(x - a) < 10 and abs(y - b) < 10 for a, b, _ in found):
                continue
            y0, x0 = max(0, y - 5), max(0, x - 5)
            r = p[y0:y + 6, x0:x + 6]
            r = r * (r > 0.5 * v)
            t = r.sum()
            gy = torch.arange(r.shape[0], device=r.device)[:, None]
            gx = torch.arange(r.shape[1], device=r.device)[None]
            found.append((x0 + float((r * gx).sum() / t), y0 + float((r * gy).sum() / t), v))
        return [((a + 0.5) * fx - 0.5, (b + 0.5) * fy - 0.5, v) for a, b, v in found[:5]]

    @torch.no_grad()
    def __call__(self, path: str, src_fps: float, out_fps: float, n_frames: int, progress=None) -> list:
        """Candidates for every processed frame (same frame numbers as run_pass1)."""
        cap = cv2.VideoCapture(path)
        w, h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        cap.release()
        size = (768, 432) if w > h else (432, 768)
        fx, fy = w / size[0], h / size[1]
        bg = self._background(path, size)

        q: queue.Queue = queue.Queue(64)
        stop = threading.Event()

        def put(item):
            while not stop.is_set():
                try:
                    q.put(item, timeout=0.5)
                    return
                except queue.Full:
                    continue

        def read():
            try:
                for _k, _t, f in FrameReader(path, src_fps, out_fps):
                    if stop.is_set():
                        return
                    put(cv2.resize(f, size, interpolation=cv2.INTER_AREA))
                put(None)
            except Exception as e:  # noqa: BLE001 - handed to the caller below
                put(e)

        threading.Thread(target=read, daemon=True).start()
        out: list = []
        buf: list = []
        maps: dict = {}   # frame -> (weighted sum of heat maps, weight)
        base = 0          # frame number of buf[0]
        end = False
        try:
            while not end:
                while len(buf) < SEQ + STRIDE * (GROUPS - 1):
                    f = q.get()
                    if isinstance(f, Exception):
                        raise f
                    if f is None:
                        end = True
                        break
                    buf.append(self._tensor(f))
                if not buf:
                    break
                if end:
                    while len(buf) < SEQ:  # very short video: repeat the first frame
                        buf.insert(0, buf[0])
                        base -= 1
                    starts = sorted({*range(0, len(buf) - SEQ + 1, STRIDE), len(buf) - SEQ})
                else:
                    starts = list(range(0, STRIDE * GROUPS, STRIDE))
                for i in range(0, len(starts), GROUPS):
                    part = starts[i:i + GROUPS]
                    x = torch.stack([torch.cat([bg, *buf[s:s + SEQ]]) for s in part])
                    with torch.autocast("cuda", enabled=self.device.startswith("cuda")):
                        z = self.net(x)
                    z = torch.sigmoid(z.float())
                    for s, y in zip(part, z):
                        for j in range(SEQ):
                            k = base + s + j
                            if k < len(out):
                                continue
                            wt = 1.0 + min(j, SEQ - 1 - j) / 3  # the middle of a group is most reliable
                            m, n = maps.get(k, (0, 0.0))
                            maps[k] = (m + y[j] * wt, n + wt)
                upto = base + (len(buf) if end else STRIDE * GROUPS)
                for k in range(len(out), upto):
                    m, n = maps.pop(k)
                    out.append(self._candidates(m / n, fx, fy))
                buf = buf[STRIDE * GROUPS:]
                base += STRIDE * GROUPS
                if progress and n_frames:
                    progress(min(1.0, len(out) / n_frames))
        finally:
            stop.set()
        return (out + [[] for _ in range(n_frames)])[:n_frames]
