"""Ball track clean-up, hits, bounces, rallies and (rule-based) shot types."""
from __future__ import annotations

import numpy as np

from .court import NET_Y, NVZ

COURT_LEN = 44.0

SHOT_TYPES = ["Serve", "Return", "Drive", "Drop", "Dink", "Volley", "Lob", "Overhead"]
REACH_H = 0.18  # how far to the side of their outline a player can hit the ball, in body heights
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
    """Which player (if any) is close enough to the ball at frame k to have hit it.

    Returns (distance, pid, obs, low) where low=True means the ball is down at
    the player's feet (a bounce next to them, not a hit).
    """
    best = None
    for pid, o in players_at(k):
        x1, y1, x2, y2 = o.box
        w, h = x2 - x1, y2 - y1
        reach = max(0.45 * w, REACH_H * h)  # side-on, a player looks narrow but reaches as far
        if x1 - reach <= x <= x2 + reach and y1 - 0.35 * h <= y <= y2 + 0.05 * h:
            d = np.hypot(x - (x1 + x2) / 2, y - (y1 + 0.35 * h))
            low = y > y1 + 0.78 * h
            if best is None or d < best[0]:
                best = (d, pid, o, low)
    return best


def _near(times, t, before=0.12, after=0.12):
    """Is there a sound within [t - after, t + before]? (t already includes the A/V offset)"""
    if times is None or len(times) == 0:
        return False
    i = np.searchsorted(times, t - after)
    return i < len(times) and times[i] <= t + before


def audio_offset(cand_times, audio_times):
    """Sound-vs-picture lag (s): the shift that lines up most ball turns with sounds.
    Cameras differ (we've seen 0 to 0.1 s), so measure it per video."""
    if len(cand_times) < 5 or len(audio_times) < 5:
        return 0.05
    best = (0, 0.05)
    for off in np.arange(-0.15, 0.25, 0.01):
        sh = cand_times + off
        idx = np.clip(np.searchsorted(audio_times, sh), 1, len(audio_times) - 1)
        d = np.minimum(np.abs(audio_times[idx] - sh), np.abs(audio_times[idx - 1] - sh))
        m = int((d < 0.04).sum())
        if m > best[0]:
            best = (m, float(off))
    return best[1]


def _at_feet(players, x, y):
    for _pid, o in players:
        x1, y1, x2, y2 = o.box
        w, h = x2 - x1, y2 - y1
        if x1 - 0.15 * w <= x <= x2 + 0.15 * w and y1 + 0.75 * h <= y <= y2 + 0.08 * h:
            return True
    return False


def static_spots(cands_per_frame, cell=12, min_frac=0.04, min_frames=60, players_at=None):
    """Grid cells where the 'ball' sits still in many frames: yellow logos on
    banners, lights, a ball lying by the fence. A real ball keeps moving."""
    counts = {}
    for k, cands in enumerate(cands_per_frame):
        seen = set()
        players = list(players_at(k)) if (players_at is not None and cands) else []
        for c in cands or ():
            if players and _at_feet(players, c[0], c[1]):
                continue  # bright shoes of a player standing still are not a logo
            seen.add((int(c[0]) // cell, int(c[1]) // cell))
        for key in seen:
            counts[key] = counts.get(key, 0) + 1
    n = max(1, len(cands_per_frame))
    hot = {key for key, v in counts.items() if v >= max(min_frames, min_frac * n)}
    # include neighbours so jitter across a cell edge is caught too
    return {(x + dx, y + dy) for x, y in hot for dx in (-1, 0, 1) for dy in (-1, 0, 1)}, cell


def pick_ball(cands_per_frame, players_at):
    """Per frame, the most confident ball candidate that isn't at a player's feet
    (neon shoes are the commonest false ball) or on a fixed spot (a logo)."""
    hot, cell = static_spots(cands_per_frame, players_at=players_at)
    out = []
    for k, cands in enumerate(cands_per_frame):
        if not cands:
            out.append(None)
            continue
        players = list(players_at(k))
        pick = next((c for c in cands
                     if (int(c[0]) // cell, int(c[1]) // cell) not in hot and not _at_feet(players, c[0], c[1])), None)
        out.append(pick)
    return out


def drop_resting_ball(ball, fps, players_at, min_s=0.3):
    """Remove 'ball' points that sit at a player's feet for a while: bright shoes
    fooling the ball model, or a ball resting by the server."""
    n = len(ball)
    at_feet = np.zeros(n, bool)
    for k in range(n):
        if np.isnan(ball[k]).any():
            continue
        x, y = ball[k]
        for _pid, o in players_at(k):
            x1, y1, x2, y2 = o.box
            w, h = x2 - x1, y2 - y1
            if x1 - 0.15 * w <= x <= x2 + 0.15 * w and y1 + 0.75 * h <= y <= y2 + 0.08 * h:
                at_feet[k] = True
                break
    run = int(fps * min_s)
    k = 0
    out = ball.copy()
    while k < n:
        if at_feet[k]:
            j = k
            while j < n and (at_feet[j] or np.isnan(ball[j]).any()) and j - k < fps * 60:
                j += 1
            if j - k >= run:
                out[k:j] = np.nan
            k = j
        else:
            k += 1
    return out


def detect_events(ball, fps, W, players_at, court, audio_times=None):
    """Hits and bounces from the ball path, confirmed by paddle sounds when the
    video has audio.

    A direction change down at a player's feet, or away from any player, is a
    bounce. Near a player's hitting zone it is a hit if a paddle sound is close
    in time (or, with no audio, if the turn is sharp). A paddle sound with the
    ball in a player's hitting zone but no clear turn is also a hit; that catches
    the hit straight after a bounce, which the turn test tends to swallow.
    """
    n = len(ball)
    has_audio = audio_times is not None and len(audio_times) > 0
    lag = max(2, int(round(fps * 0.1)))
    min_step = 0.002 * W
    scores = np.zeros(n)
    down_up = np.zeros(n, bool)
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
            down_up[t] = v1[1] > 0 and v2[1] < 0  # falling, then rising in the image
    off = 0.05
    if has_audio:
        # calibrate only on turns in a player's hitting zone; bounces pull it off
        zone = []
        for k in np.nonzero(scores)[0]:
            nb = _player_at(players_at, k, ball[k][0], ball[k][1])
            if nb and not nb[3]:
                zone.append(k / fps)
        off = audio_offset(np.array(zone), np.asarray(audio_times))
    events = []
    min_sep = int(fps * 0.2)
    t = 0
    while t < n:
        if scores[t] > 0:
            j = t + int(np.argmax(scores[t:t + min_sep]))
            x, y = ball[j]
            near = _player_at(players_at, j, x, y)
            tj = j / fps
            sound = _near(audio_times, tj + off) if has_audio else None
            is_hit = False
            if near and not (near[3] and down_up[j]):
                is_hit = sound if has_audio else scores[j] > 0.9
                if has_audio and not sound and scores[j] > 1.6 and not down_up[j]:
                    is_hit = True  # very sharp reversal at the paddle, sound masked
            if is_hit:
                events.append({"k": j, "kind": "hit", "player": near[1], "o": near[2], "x": float(x), "y": float(y)})
            else:
                cx, cy = court.to_court([(x, y)])[0]
                events.append({"k": j, "kind": "bounce", "x": float(x), "y": float(y),
                               "cx": float(cx), "cy": float(cy)})
            t = j + min_sep
        else:
            t += 1
    if has_audio:
        taken = np.array(sorted(e["k"] for e in events if e["kind"] == "hit"))
        for ta in audio_times:
            k = int(round((ta - off) * fps))
            if k < 0 or k >= n:
                continue
            if len(taken) and np.min(np.abs(taken - k)) < fps * 0.25:
                continue
            # ball position around the contact: nearest tracked point within 0.1 s
            cand = [kk for kk in range(max(0, k - lag), min(n, k + lag + 1)) if not np.isnan(ball[kk]).any()]
            if not cand:
                continue
            kk = min(cand, key=lambda q: abs(q - k))
            x, y = ball[kk]
            near = _player_at(players_at, kk, x, y)
            if near and not near[3]:
                events.append({"k": kk, "kind": "hit", "player": near[1], "o": near[2], "x": float(x), "y": float(y)})
                taken = np.sort(np.append(taken, kk))
        events.sort(key=lambda e: e["k"])
    for e in events:
        e["avOffset"] = round(off, 3)
    return events


def held_frames(ball, fps, players_at, min_s=0.6, spread=0.3, release_s=0.2):
    """Frames where a player is holding the ball (or a shoe, wristband or cap is
    mistaken for it): it stays at the same spot on the body, wherever the player goes.
    In play the ball crosses the body in a moment, so its place on the body changes."""
    n = len(ball)
    win = max(3, int(round(fps * min_s)))
    rel = {}
    for k in range(n):
        if np.isnan(ball[k]).any():
            continue
        x, y = ball[k]
        for pid, o in players_at(k):
            x1, y1, x2, y2 = o.box
            w, h = x2 - x1, max(1.0, y2 - y1)
            if x1 - 0.35 * w <= x <= x2 + 0.35 * w and y1 - 0.15 * h <= y <= y2 + 0.08 * h:
                rel.setdefault(pid, np.full((n, 2), np.nan, np.float32))[k] = ((x - (x1 + x2) / 2) / h, (y - y1) / h)
    held = np.zeros(n, bool)
    seen = ~np.isnan(ball).any(1)
    for r in rel.values():
        on = ~np.isnan(r[:, 0])
        for k in np.nonzero(on)[0]:
            s = slice(k, k + win)
            m = on[s]
            if k + win > n or m.sum() < 0.6 * win or (seen[s] & ~m).any():
                continue
            q = r[s][m]
            if (q.max(0) - q.min(0)).max() <= spread:
                held[s] = True
    rel_n = int(round(fps * release_s))  # the hit that ends a hold (a serve) stays
    k = 0
    while k < n:
        if held[k]:
            j = k
            while j < n and held[j]:
                j += 1
            held[max(k, j - rel_n):j] = False
            k = j
        else:
            k += 1
    return held


def ball_activity(ball, fps, W):
    """Per-frame 0..1 'ball in play' score: share of the last ~1 s with a moving ball."""
    n = len(ball)
    ok = ~np.isnan(ball).any(1)
    moving = np.zeros(n, bool)
    lag = max(1, int(round(fps * 0.1)))
    for t in range(lag, n):
        if ok[t] and ok[t - lag]:
            moving[t] = np.hypot(*(ball[t] - ball[t - lag])) > 0.004 * W * lag
    win = max(3, int(fps))
    return np.convolve(moving.astype(float), np.ones(win) / win, mode="same")


def _hits_in(hits, seg, fps):
    a, b = seg
    return [h for h in hits if a - fps * 0.5 <= h["k"] <= b + fps * 0.5]


def _join_play(segs, hits, fps, max_s=1.2):
    """Don't split a point in two when the ball is lost for a moment: join a
    segment to the previous one when the touches either side are close in time."""
    out = []
    for sg in segs:
        if out:
            prev, cur = _hits_in(hits, out[-1], fps), _hits_in(hits, sg, fps)
            if prev and cur and (cur[0]["k"] - prev[-1]["k"]) / fps <= max_s:
                out[-1] = [out[-1][0], sg[1]]
                continue
        out.append(list(sg))
    return out


def _stayed_near(h0, h1, ball, limit=1.5):
    """True when the ball stayed close to the player between two touches (bouncing
    it before serving). If the ball went away and came back, the return in between
    was missed and the first touch is a real serve."""
    if ball is None or "o" not in h0:
        return False
    seg = ball[h0["k"] + 1:h1["k"]]
    seg = seg[~np.isnan(seg).any(1)]
    if len(seg) < 3:
        return False
    x1, y1, x2, y2 = h0["o"].box
    bh = max(1.0, y2 - y1)
    d = np.hypot(seg[:, 0] - (x1 + x2) / 2, seg[:, 1] - (y1 + y2) / 2) / bh
    return float(np.max(d)) <= limit


def _drop_carry(rh, fps, ball):
    """Drop a player just keeping the ball after a point (catching it, bouncing it).

    Looks at the last touches of a rally: three or more in a row by one player,
    with the ball beside them in between. Only the first can be a real shot. The
    limit is tighter than before a serve: at the net the far players are close in
    the picture, so a real exchange can stay within 1.5 body heights.
    """
    j = len(rh) - 1
    while (j > 0 and rh[j - 1]["player"] == rh[j]["player"] and (rh[j]["k"] - rh[j - 1]["k"]) / fps < 3.0
           and _stayed_near(rh[j - 1], rh[j], ball, limit=1.0)):
        j -= 1
    if len(rh) - j < 3:
        return rh
    if any(h["player"] != rh[j]["player"] for h in rh[:j]):
        return rh[:j + 1]
    # nobody else touched it: a serve only if the ball leaves after the last touch
    return [] if _stayed_near(rh[-1], {"k": rh[-1]["k"] + int(fps)}, ball) else rh


def _from_baseline(h, ft):
    """Is the hitter within `ft` feet of their own baseline, or behind it?"""
    cy = h["o"].court[1]
    return min(cy, COURT_LEN - cy) <= ft


def _tidy_points(points, min_pause_s=6.0, split_s=1.0, base_ft=5.0):
    """Remove ball passing that looks like a point, and join points cut in two.

    points: (start_s, end_s, hits). After a point the ball has to be fetched and the
    server has to get ready, so a new one doesn't start within a few seconds, and it
    starts from the baseline. A one- or two-shot point that breaks either rule is not a
    point (short points that keep both can be real: an ace or a missed return). A longer
    one that carries straight on from the last, away from the baseline, is the same point.
    """
    out = []
    for start, end, rh in points:
        if not rh:
            continue
        pause = start - out[-1][1] if out else float("inf")
        served = _from_baseline(rh[0], base_ft)
        if len(rh) <= 2 and (pause < min_pause_s or not served):
            continue
        if pause < split_s and not served:
            out[-1] = (out[-1][0], end, out[-1][2] + rh)
            continue
        out.append((start, end, rh))
    return out


def _clear_serve(h, ball, fps, base_ft=6.0):
    """Clearly a serve: hit from the baseline, the ball was beside the hitter until then
    (in the hand, or bounced), and it flew well away straight after."""
    if ball is None or "o" not in h or not _from_baseline(h, base_ft):
        return False
    k, (x1, y1, x2, y2) = h["k"], h["o"].box
    bh = max(1.0, y2 - y1)

    def dist(a, b):
        seg = ball[max(0, a):max(0, b)]
        seg = seg[~np.isnan(seg).any(1)]
        return np.hypot(seg[:, 0] - (x1 + x2) / 2, seg[:, 1] - (y1 + y2) / 2) / bh

    before, after = dist(k - int(fps * 0.6), k), dist(k + 1, k + int(fps * 0.7))
    return (len(before) >= 0.5 * int(fps * 0.6) and float(before.max()) <= 1.0
            and len(after) >= 4 and float(after.max()) > 2.0)


def _split_at_serve(clean, ball, fps, pause_s=2.5, drop_s=6.0):
    """A clear serve after a pause starts a new point, whatever was joined on before it."""
    parts = [[]]
    for h in clean:
        if parts[-1] and (h["k"] - parts[-1][-1]["k"]) / fps >= pause_s and _clear_serve(h, ball, fps):
            parts.append([])
        parts[-1].append(h)
    # a few touches just before a serve, not begun by a serve, are the ball being passed back
    return [p for i, p in enumerate(parts) if i + 1 == len(parts) or len(p) > 3
            or (len(p) > 1 and _clear_serve(p[0], ball, fps))
            or (parts[i + 1][0]["k"] - p[-1]["k"]) / fps > drop_s]


def _short_points(points, hits, ball, fps, team_of, pause_s=6.0, reply_s=2.5):
    """Add points too short for the length rule: a clear serve, answered by the other team,
    with no other point close by."""
    out = list(points)
    for i, h in enumerate(hits):
        t = h["k"] / fps
        if any(a - 3.0 < t < b + pause_s for a, b, _ in out) or not _clear_serve(h, ball, fps):
            continue
        reply = next((g for g in hits[i + 1:] if team_of.get(g["player"]) != team_of.get(h["player"])), None)
        if reply is None or (reply["k"] - h["k"]) / fps > reply_s:
            continue
        out.append((max(0.0, t - 0.6), reply["k"] / fps + 1.0, [h, reply]))
    return sorted(out, key=lambda p: p[0])


def _clean_touches(rh, fps, ball, team_of):
    """Leave out the server bouncing the ball before the serve, and double-counted hits."""
    rh = list(rh)
    # leading same-team run = pre-serve bounces: keep the last one as the serve
    # only quick runs (bounce rhythm, < 1.5 s apart): a long same-team run means
    # the other team's hits were missed, not that these are pre-serve bounces
    while (len(rh) >= 2 and team_of.get(rh[0]["player"]) is not None
           and team_of.get(rh[0]["player"]) == team_of.get(rh[1]["player"])
           and (rh[1]["k"] - rh[0]["k"]) / fps < 1.5):
        rh.pop(0)
    # the server bouncing the ball before serving: same player again within 3 s
    while (len(rh) >= 2 and rh[0]["player"] == rh[1]["player"] and (rh[1]["k"] - rh[0]["k"]) / fps < 3.0
           and _stayed_near(rh[0], rh[1], ball)):
        rh.pop(0)
    clean = []
    for h in rh:
        if clean and team_of.get(h["player"]) == team_of.get(clean[-1]["player"]) and (h["k"] - clean[-1]["k"]) / fps < 0.8:
            clean[-1] = h  # keep the second: the first is usually the bounce before it
            continue
        clean.append(h)
    return clean


def rallies_from_play(play, hits, fps, team_of, ball):
    """Rallies whose start and end were judged from the players and the ball (see play.py).

    The rally stands even when the ball was lost and no shot was seen; it is then marked
    source "players", so nothing downstream takes its shot count as complete."""
    out = []
    for n, (start, end) in enumerate(play, 1):
        rh = [h for h in hits if start - 0.7 <= h["k"] / fps <= end + 0.3 and "rally" not in h]
        rh = _clean_touches(_drop_carry(rh, fps, ball) if rh else [], fps, ball, team_of)
        for j, h in enumerate(rh):
            h["rally"], h["idx"] = n, j
        out.append({"n": n, "start": round(start, 2), "end": round(end, 2), "shots": len(rh),
                    "source": "ball" if len(rh) >= 2 else "players"})
    return out


def rallies_from_hits(hits, fps, n_frames, team_of=None, activity=None, max_gap_s=2.5, min_len_s=2.5, ball=None, tidy=False):
    """Find rallies.

    Rallies come from ball activity (a moving ball tracked for a while), split
    wherever the ball is lost or still for too long, so a missed hit can't drop
    a point and a burst of false hits can't join two points. Hits are then
    attached to the rally they fall in. In pickleball the ball crosses the net
    between hits, so a run of same-team hits at the start of a rally is the
    server bouncing the ball: the rally starts at the last of them (the serve).
    Inside a rally, a same-team repeat within 0.8 s is treated as one hit (the last; the first is usually the bounce).
    """
    team_of = team_of or {}
    segs = []
    if activity is not None and len(activity):
        act = activity > 0.25
        k = 0
        n = len(act)
        while k < n:
            if act[k]:
                j = k
                while j < n and act[j]:
                    j += 1
                segs.append([k, j])
                k = j
            else:
                k += 1
        merged = []
        for a, b in segs:
            if merged and (a - merged[-1][1]) / fps < 1.0:
                merged[-1][1] = b
            else:
                merged.append([a, b])
        segs = [sg for sg in merged if (sg[1] - sg[0]) / fps >= min_len_s]
        segs = _join_play(segs, hits, fps)
    if not segs:  # no ball activity signal: fall back to hit timing alone
        cur = None
        for h in hits:
            if cur is None or (h["k"] - cur[1]) / fps > max_gap_s:
                cur = [h["k"], h["k"]]
                segs.append(cur)
            cur[1] = h["k"]
        segs = [sg for sg in segs if sg[1] > sg[0]]

    rallies = []
    for a, b in segs:
        rh = [h for h in hits if a - fps * 0.5 <= h["k"] <= b + fps * 0.5]
        kept = _drop_carry(rh, fps, ball)
        if rh and not kept:
            continue  # only ball handling: not a point
        rh = kept
        clean = _clean_touches(rh, fps, ball, team_of)
        for part in (_split_at_serve(clean, ball, fps) if tidy else [clean]):
            start_k = part[0]["k"] - int(fps * 0.6) if part else a
            end_k = min(b, part[-1]["k"] + int(fps * 2.0)) if part else b
            rallies.append((max(a - int(fps * 0.5), start_k), end_k, part))

    points = [(max(0.0, a / fps), min(n_frames / fps, b / fps + 0.5), rh) for a, b, rh in rallies]
    points = [p for p in points if p[1] - p[0] >= min_len_s]
    if tidy:
        points = _short_points(_tidy_points(points), hits, ball, fps, team_of)
    out = []
    for start, end, rh in points:
        num = len(out) + 1
        out.append({"n": num, "start": round(start, 2), "end": round(end, 2), "shots": len(rh)})
        for j, h in enumerate(rh):
            h["rally"] = num
            h["idx"] = j
    return out


def classify_shots(hits, ball, fps, court, H, in_play=None):
    """Rule-based shot types. Rough by design; labelled 'estimated' in the app.

    in_play: the ball without the frames where a player holds it (see held_frames)."""
    in_play_known = in_play is not None
    in_play = in_play if in_play_known else ball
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
    by_rally = {}
    for h in hits:
        if "rally" in h:
            by_rally.setdefault(h["rally"], []).append(h)

    def came_over_old(h):
        # Before a serve the ball is in the server's hand or bouncing at their feet.
        # If it was far from the hitter just before, it came over the net.
        k, o = h["k"], h["o"]
        seg = in_play[max(0, k - int(fps * 0.8)):max(0, k - int(fps * 0.2))]  # a held ball did not come over
        seg = seg[~np.isnan(seg).any(1)]
        if len(seg) < 3:
            return False
        x1, y1, x2, y2 = o.box
        bh = max(1.0, y2 - y1)
        fx, fy = (x1 + x2) / 2, (y1 + y2) / 2
        d = np.hypot(seg[:, 0] - fx, seg[:, 1] - fy) / bh
        return float(np.median(d)) > 1.0

    def flew_in(h):
        # Followed in the air from well away to the hitter: someone else served. A spot that
        # jumps or stays put (another ball, a logo, a ball in a partner's hand) doesn't count.
        k, (x1, y1, x2, y2) = h["k"], h["o"].box
        bh = max(1.0, y2 - y1)
        top = last = None  # furthest and latest distance of the current unbroken track
        for q in range(max(0, k - int(fps * 1.2)), k + 1):
            if np.isnan(in_play[q]).any():
                continue
            d = float(np.hypot(in_play[q][0] - (x1 + x2) / 2, in_play[q][1] - (y1 + y2) / 2)) / bh
            if last is None or q - last[0] > 4 or abs(d - last[1]) > 1.5 * (q - last[0]):
                top = d
            top = max(top, d)
            last = (q, d)
            if top > 1.4 and d < 2.0 and top - d > 1.0:
                return True
        return False

    came_over = flew_in if in_play_known else came_over_old

    def prev_far(h):
        # the shot before came from the other end of the court
        r = by_rally.get(h.get("rally"), [])
        i = h.get("idx", 0)
        if i < 1 or i - 1 >= len(r):
            return False
        return (r[i - 1]["o"].court[1] < NET_Y) != (h["o"].court[1] < NET_Y)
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
        back = min(cy, COURT_LEN - cy)  # feet from the hitter's own baseline (negative = behind it)
        if h.get("idx") == 0 and back <= 6 and not came_over(h):
            t = "Serve"  # first shot of the point, from behind the baseline
        elif h.get("idx") == 0 and back <= 12:
            t = "Return"  # the ball arrived from the other end: the serve itself was missed
        elif h.get("idx") == 1 and back <= 12 and prev_far(h):
            t = "Return"  # second shot, deep, from the other end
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
