"""Per-player positions, speed, distance and kitchen time, plus the timeline JSON
the app's Match Vision page reads."""
from __future__ import annotations

import base64

import cv2
import numpy as np

from .court import FT_TO_M, NET_Y
from .events import KITCHEN_BAND_FT, SHOT_TYPES

FTS_TO_KMH = 1.09728
MAX_KMH = 28.0
SERIES_HZ = 2


def player_tracks(ident_obs, n_frames, seg_every):
    """pid -> dict(seg_k -> Obs), keeping the most confident Obs per frame."""
    out = {}
    for pid, ident in ident_obs.items():
        d = {}
        for o in ident["obs"]:
            if o.k not in d or o.conf > d[o.k].conf:
                d[o.k] = o
        out[pid] = d
    return out


def _smooth(a, win):
    if len(a) < 3:
        return a
    win = max(3, win | 1)
    pad = win // 2
    ap = np.pad(a, ((pad, pad), (0, 0)), mode="edge")
    ker = np.ones(win) / win
    return np.stack([np.convolve(ap[:, i], ker, mode="valid") for i in range(a.shape[1])], 1)


def movement(track: dict, fps: float):
    """Smoothed court positions with speed (km/h) and cumulative distance (m)."""
    ks = np.array(sorted(track))
    if len(ks) == 0:
        return None
    pos = np.array([track[k].court for k in ks], np.float32)
    pos[:, 0] = np.clip(pos[:, 0], -6, 26)
    pos[:, 1] = np.clip(pos[:, 1], -14, 58)
    t = ks / fps
    seg_dt = float(np.median(np.diff(t))) if len(t) > 1 else 1 / 15
    # median then mean filter: kills mask-foot jitter without lagging real moves
    from scipy.ndimage import median_filter  # noqa: WPS433

    pos = median_filter(pos, size=(5, 1), mode="nearest")
    pos = _smooth(pos, int(round(0.5 / seg_dt)))
    step = np.zeros(len(t))
    spd = np.zeros(len(t))
    if len(t) > 1:
        d = np.hypot(*np.diff(pos, axis=0).T)
        dt = np.diff(t)
        ok = (dt < 1.0) & (d / np.maximum(dt, 1e-3) < 26.0)
        step[1:] = np.where(ok, d, 0.0)
        # speed over a ~1 s window
        w = max(1, int(round(0.5 / seg_dt)))
        for i in range(len(t)):
            a, b = max(0, i - w), min(len(t) - 1, i + w)
            if t[b] - t[a] > 0 and t[b] - t[a] < 2.5:
                spd[i] = step[a + 1:b + 1].sum() / (t[b] - t[a])
    kmh = np.clip(spd * FTS_TO_KMH, 0, MAX_KMH)
    dist_m = np.cumsum(np.where(spd * FTS_TO_KMH > 1.0, step, 0.0)) * FT_TO_M
    return {"t": t, "pos": pos, "kmh": kmh, "dist": dist_m}


def _in_rally(rallies, tt):
    if not rallies:
        return True
    return any(r["start"] <= tt <= r["end"] for r in rallies)


def thumb(img):
    if img is None or img.size == 0:
        return None
    h = 160
    s = h / img.shape[0]
    im = cv2.resize(img, (max(1, int(img.shape[1] * s)), h), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", im, [cv2.IMWRITE_JPEG_QUALITY, 82])
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode() if ok else None


def build_timeline(info, p1, players, moves, hits, bounces, rallies, thumbs, meta):
    duration = p1.n_frames / p1.proc_fps
    n = int(np.ceil(duration * SERIES_HZ)) + 1
    grid = np.arange(n) / SERIES_HZ
    series = {}
    for p in players:
        pid = p["id"]
        m = moves.get(pid)
        xs = [None] * n
        ys = [None] * n
        vs = [0.0] * n
        ds = [0.0] * n
        kit = [0.0] * n
        if m is not None and len(m["t"]):
            t = m["t"]
            idx = np.searchsorted(t, grid)
            kit_acc = 0.0
            for i, g in enumerate(grid):
                j = min(len(t) - 1, idx[i])
                if j > 0 and abs(t[j - 1] - g) < abs(t[j] - g):
                    j -= 1
                ds[i] = round(float(m["dist"][j] if t[j] <= g + 0.5 else (m["dist"][j - 1] if j else 0)), 1)
                if abs(t[j] - g) <= 0.75:
                    x, y = m["pos"][j]
                    xs[i] = round(float(x), 1)
                    ys[i] = round(float(y), 1)
                    vs[i] = round(float(m["kmh"][j]), 1)
                    if abs(float(y) - NET_Y) <= KITCHEN_BAND_FT and _in_rally(rallies, g):
                        kit_acc += 1.0 / SERIES_HZ
                kit[i] = round(kit_acc, 1)
            # distance never goes backwards
            ds = list(np.maximum.accumulate(np.array(ds)))
            ds = [round(float(v), 1) for v in ds]
        series[pid] = {"x": xs, "y": ys, "v": vs, "d": ds, "kitchen": kit}

    # Team intensity per second: average speed + shot pace.
    secs = int(np.ceil(duration)) + 1
    intensity = {}
    for team in "AB":
        pids = [p["id"] for p in players if p["team"] == team]
        if not pids:
            continue
        sp = np.zeros(secs)
        for pid in pids:
            v = np.array(series[pid]["v"], float)
            for s in range(secs):
                sp[s] += v[s * SERIES_HZ: (s + 1) * SERIES_HZ].mean() if s * SERIES_HZ < len(v) else 0
        sp /= len(pids)
        shots = np.zeros(secs)
        for h in hits:
            if h["player"] in pids:
                s = int(h["k"] / p1.proc_fps)
                shots[max(0, s - 1): s + 2] += 1
        val = sp / MAX_KMH + 0.35 * shots
        val = np.convolve(val, np.ones(3) / 3, mode="same")
        intensity[team] = [round(float(x), 3) for x in val]

    return {
        "version": 1,
        "estimated": True,
        "video": {"fps": round(info["fps"], 3), "width": info["width"], "height": info["height"],
                  "duration": round(duration, 2)},
        "players": [{k: v for k, v in p.items() if not k.startswith("_")} | {"photo": thumbs.get(p["id"])}
                    for p in players],
        "rallies": rallies,
        "hits": [{"t": round(h["k"] / p1.proc_fps, 2), "p": h["player"], "type": h.get("type"),
                  "rally": h.get("rally")} for h in hits],
        "bounces": [{"t": round(b["k"] / p1.proc_fps, 2), "x": round(b["cx"], 1), "y": round(b["cy"], 1)}
                    for b in bounces if -4 <= b["cx"] <= 24 and -6 <= b["cy"] <= 50],
        "shotTypes": SHOT_TYPES,
        "seriesHz": SERIES_HZ,
        "series": series,
        "intensity": intensity,
        "meta": meta,
    }
