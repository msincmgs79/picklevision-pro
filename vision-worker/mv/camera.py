"""Where the phone stood, worked out from the four court corners.

The corners give the lens and the camera's place as long as the picture's centre is the lens's centre (an
uncropped video). Two facts about the court each give the lens: its corners are square, and it is 44 ft by
20 ft. The first says nothing when the court is seen from straight behind; there the second one is used.
"""
from __future__ import annotations

import logging

import cv2
import numpy as np

from .court import COURT_L, COURT_W, NET_Y

log = logging.getLogger("mv.camera")

STRAIGHT = 20.0     # degrees off the court's length, seen from the middle of the net
SIDE = 40.0         # the shot filter was tested at 0-32 degrees
HIGH = 8.0          # feet; it was tested at 2.5-6.5
LENS = (0.25, 2.0)  # focal length over the picture's long side: 0.35-1.0 in 88 matches


def position(corners, width, height, by_size=False):
    """{turn, height, lens} or None when the corners do not fit any real camera.
    by_size: get the lens from the court's length and width instead of from its square corners."""
    try:
        c = np.array(corners, np.float32).reshape(4, 2) - np.float32([width / 2, height / 2])
        court = np.float32([[0, 0], [COURT_W, 0], [COURT_W, COURT_L], [0, COURT_L]])
        m = cv2.getPerspectiveTransform(court, c).astype(float)
        a, b = m[:, 0], m[:, 1]
        with np.errstate(all="ignore"):  # one of the two can be impossible to work out
            if by_size:
                f2 = (a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2) / (b[2] ** 2 - a[2] ** 2)
            else:
                f2 = -(a[0] * b[0] + a[1] * b[1]) / (a[2] * b[2])
        if not (np.isfinite(f2) and f2 > 0):
            return None
        f = float(np.sqrt(f2))
        r = np.diag([1 / f, 1 / f, 1]) @ m
        r /= (np.linalg.norm(r[:, 0]) + np.linalg.norm(r[:, 1])) / 2
        x, y, z = -np.linalg.pinv(np.stack([r[:, 0], r[:, 1], np.cross(r[:, 0], r[:, 1])], 1)) @ r[:, 2]
    except (cv2.error, np.linalg.LinAlgError, ZeroDivisionError, TypeError, ValueError):
        return None
    if not np.isfinite([x, y, z]).all():
        return None
    return {"turn": float(np.degrees(np.arctan2(abs(x - COURT_W / 2), y - NET_Y))), "height": float(abs(z)),
            "lens": f / max(width, height)}


def _known(p):
    return p is not None and LENS[0] <= p["lens"] <= LENS[1]


def view(corners, width, height):
    """'corner', 'straight', 'side', 'high' or 'unknown'."""
    p = position(corners, width, height)
    if _known(p) and p["turn"] >= STRAIGHT:
        v = "side" if p["turn"] > SIDE else "high" if p["height"] > HIGH else "corner"
    else:  # straight behind, or not to be told from the square corners
        p = position(corners, width, height, by_size=True)
        if not _known(p) or p["turn"] >= STRAIGHT:
            v = "unknown"
        else:
            v = "high" if p["height"] > HIGH else "straight"
    log.info("camera: %s %s", v, p and {k: round(n, 2) for k, n in p.items()})
    return v
