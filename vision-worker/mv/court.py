"""Court geometry: image <-> court (feet) homography and pickleball line layout.

Court coordinates follow the existing backend: x 0..20 ft (width), y 0..44 ft
(length), y=0 is the FAR baseline (top of the image), the net is at y=22.
Corners come from the app's calibration clicks, in native video pixels, in the
order top-left, top-right, bottom-right, bottom-left.
"""
from __future__ import annotations

import numpy as np
import cv2

COURT_W = 20.0
COURT_L = 44.0
NET_Y = 22.0
NVZ = 7.0  # kitchen depth from the net
FT_TO_M = 0.3048

# Pickleball lines as (x1, y1, x2, y2) in feet.
COURT_LINES = [
    (0, 0, 20, 0), (0, 44, 20, 44),            # baselines
    (0, 0, 0, 44), (20, 0, 20, 44),            # sidelines
    (0, NET_Y - NVZ, 20, NET_Y - NVZ),         # far kitchen line
    (0, NET_Y + NVZ, 20, NET_Y + NVZ),         # near kitchen line
    (10, 0, 10, NET_Y - NVZ),                  # far centre line
    (10, NET_Y + NVZ, 10, 44),                 # near centre line
]
NET_LINE = (0, NET_Y, 20, NET_Y)


class Court:
    def __init__(self, corners, scale: float = 1.0):
        src = np.array(corners, dtype=np.float32).reshape(4, 2) * scale
        dst = np.array([[0, 0], [COURT_W, 0], [COURT_W, COURT_L], [0, COURT_L]], dtype=np.float32)
        self.H = cv2.getPerspectiveTransform(src, dst)       # image -> court
        self.Hinv = cv2.getPerspectiveTransform(dst, src)    # court -> image
        self.corners = src
        # Pixel height of the court (far baseline to near baseline) for normalising speeds.
        top = (src[0] + src[1]) / 2
        bot = (src[2] + src[3]) / 2
        self.px_len = float(np.linalg.norm(bot - top)) or 1.0

    def to_court(self, pts) -> np.ndarray:
        p = np.asarray(pts, dtype=np.float32).reshape(-1, 1, 2)
        if len(p) == 0:
            return np.zeros((0, 2), np.float32)
        return cv2.perspectiveTransform(p, self.H).reshape(-1, 2)

    def to_image(self, pts) -> np.ndarray:
        p = np.asarray(pts, dtype=np.float32).reshape(-1, 1, 2)
        if len(p) == 0:
            return np.zeros((0, 2), np.float32)
        return cv2.perspectiveTransform(p, self.Hinv).reshape(-1, 2)

    def line_polys(self, steps: int = 24):
        """Image polylines for every court line (sampled so perspective is exact)."""
        out = []
        for (x1, y1, x2, y2) in COURT_LINES + [NET_LINE]:
            t = np.linspace(0, 1, steps)
            pts = np.stack([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t], 1)
            out.append(self.to_image(pts))
        return out

    def ring(self, cx: float, cy: float, r_ft: float, n: int = 40) -> np.ndarray:
        a = np.linspace(0, 2 * np.pi, n, endpoint=False)
        pts = np.stack([cx + r_ft * np.cos(a), cy + r_ft * np.sin(a)], 1)
        return self.to_image(pts)


def on_court(x: float, y: float, side_margin: float = 2.0, end_margin: float = 12.0) -> bool:
    # 2 ft at the sides: people standing beside the court (busy halls) are not players
    return -side_margin <= x <= COURT_W + side_margin and -end_margin <= y <= COURT_L + end_margin


def dist_from_net(y: float) -> float:
    return abs(y - NET_Y)
