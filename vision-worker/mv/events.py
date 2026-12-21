"""Ball track clean-up, hits, bounces, rallies and (rule-based) shot types."""
from __future__ import annotations

import numpy as np

from .court import NET_Y, NVZ

SHOT_TYPES = ["Serve", "Return", "Drive", "Drop", "Dink", "Volley", "Lob", "Overhead"]
KITCHEN_BAND_FT = NVZ + 3.0  # "at the kitchen line" = inside the NVZ or up to 3 ft behind it


def clean_ball(raw, W, max_gap=6, min_len=4):
    """raw: list of (x, y, conf)|None per processed frame -> Nx2 float array (NaN = no ball)."""
    n = len(raw)
    pts = np.full((n, 2), np.nan, np.float32)
    jump = 0.06 * W
    tracklets, cur, last_k = [], [], None
    for k, b in enumerate(raw):
        if b is None:
            continue
        x, y, _c = b
        if cur and last_k is not None:
            gap = k - last_k
            lx, ly = cur[-1][1], cur[-1][2]
            if gap > max_gap or np.hypot(x - lx, y - ly) > jump * gap:
                tracklets.append(cur)
                cur = []
        cur.append((k, x, y))
        last_k = k
    if cur:
        tracklets.append(cur)
    for tr in tracklets:
        if len(tr) < min_len:
            continue
        ks = np.array([t[0] for t in tr])
        xs = np.array([t[1] for t in tr])
        ys = np.array([t[2] for t in tr])
        full = np.arange(ks[0], ks[-1] + 1)
        pts[full, 0] = np.interp(full, ks, xs)
        pts[full, 1] = np.interp(full, ks, ys)
    return pts


def _player_at(players_at, k, x, y):
    """Which player (if any) is close enough to the ball at frame k to have hit it."""
    best = None
    for pid, o in players_at(k):
        x1, y1, x2, y2 = o.box
        w, h = x2 - x1, y2 - y1
        if x1 - 0.45 * w <= x <= x2 + 0.45 * w and y1 - 0.35 * h <= y <= y2 + 0.05 * h:
            d = np.hypot(x - (x1 + x2) / 2, y - (y1 + 0.35 * h))
            if best is None or d < best[0]:
                best = (d, pid, o)
    return best


def detect_events(ball, fps, W, players_at, court):
    """Direction changes in the ball path. Near a player = hit, else = bounce."""
    n = len(ball)
    lag = max(2, int(round(fps * 0.1)))
    min_step = 0.002 * W
    scores = np.zeros(n)
    for t in range(lag, n - lag):
        a, b, c = ball[t - lag], ball[t], ball[t + lag]
        if np.isnan(a).any() or np.isnan(b).any() or np.isnan(c).any():
            continue
        v1, v2 = b - a, c - b
        n1, n2 = np.linalg.norm(v1), np.linalg.norm(v2)
        if n1 < min_step * lag or n2 < min_step * lag:
            continue
        cos = float(np.dot(v1, v2) / (n1 * n2))
        if cos < 0.55:  # > ~57 degree turn
            scores[t] = 1 - cos
    events = []
    min_sep = int(fps * 0.35)
    t = 0
    while t < n:
        if scores[t] > 0:
            j = t + int(np.argmax(scores[t:t + min_sep]))
            x, y = ball[j]
            hit = _player_at(players_at, j, x, y)
            if hit:
                events.append({"k": j, "kind": "hit", "player": hit[1], "o": hit[2], "x": float(x), "y": float(y)})
            else:
                cx, cy = court.to_court([(x, y)])[0]
                events.append({"k": j, "kind": "bounce", "x": float(x), "y": float(y),
                               "cx": float(cx), "cy": float(cy)})
            t = j + min_sep
        else:
            t += 1
    return events


def rallies_from_hits(hits, fps, n_frames, team_of=None, max_gap_s=2.8, min_hits=2):
    """Group hits into rallies.

    In pickleball the ball must cross the net between hits, so two hits in a row
    by the same team can't both be real: before a serve that is the server
    bouncing the ball (keep only the last one, the serve); inside a rally it is a
    detection error (keep the later one).
    """
    team_of = team_of or {}
    rallies, cur = [], []
    for h in hits:
        if cur and (h["k"] - cur[-1]["k"]) / fps > max_gap_s:
            if len(cur) >= min_hits:
                rallies.append(cur)
            cur = []
        if cur and team_of.get(h["player"]) is not None and team_of.get(h["player"]) == team_of.get(cur[-1]["player"]):
            cur[-1] = h
            continue
        cur.append(h)
    if len(cur) >= min_hits:
        rallies.append(cur)
    out = []
    for i, r in enumerate(rallies):
        start = max(0.0, r[0]["k"] / fps - 0.6)
        end = min(n_frames / fps, r[-1]["k"] / fps + 1.2)
        out.append({"n": i + 1, "start": round(start, 2), "end": round(end, 2), "shots": len(r)})
        for j, h in enumerate(r):
            h["rally"] = i + 1
            h["idx"] = j
    return out


def classify_shots(hits, ball, fps, court, H):
    """Rule-based shot types. Rough by design; labelled 'estimated' in the app."""
    speeds = []
    w = max(2, int(fps * 0.3))
    for h in hits:
        k = h["k"]
        seg = ball[k:k + w]
        seg = seg[~np.isnan(seg).any(1)]
        sp = float(np.linalg.norm(seg[-1] - seg[0]) / court.px_len / (len(seg) / fps)) if len(seg) >= 3 else np.nan
        h["_speed"] = sp
        speeds.append(sp)
    med = float(np.nanmedian(speeds)) if np.isfinite(speeds).any() else 1.0
    far_base_y = float(court.to_image([(10, 0)])[0][1])
    for h in hits:
        o = h["o"]
        cx, cy = o.court
        dnet = abs(cy - NET_Y)
        x1, y1, x2, y2 = o.box
        rel = (h["y"] - y1) / max(1.0, (y2 - y1))
        sp = h["_speed"] if np.isfinite(h["_speed"]) else med
        k = h["k"]
        ahead = ball[k:k + int(fps * 1.0)]
        ahead = ahead[~np.isnan(ahead).any(1)]
        apex = float(ahead[:, 1].min()) if len(ahead) else h["y"]
        if h.get("idx") == 0:
            t = "Serve"
        elif h.get("idx") == 1:
            t = "Return"
        elif rel < 0.02:
            t = "Overhead"
        elif apex < far_base_y - 0.12 * H and dnet > NVZ:
            t = "Lob"
        elif dnet <= KITCHEN_BAND_FT:
            t = "Dink" if sp < 1.0 * med else "Volley"
        else:
            t = "Drive" if sp >= 1.1 * med else "Drop"
        h["type"] = t
    return hits
