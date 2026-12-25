"""Estimated score for doubles with side-out scoring. Off unless VISION_SCORE=1.

Nobody can see a point being awarded, but who serves next, and from which side, says
who won the last point. So:
  1. find every serve from how the four players stand and the ball crossing the net;
  2. note who seems to serve, from which court, and how the point seemed to end;
  3. find the most likely whole match that obeys the serving rules;
  4. draw many other matches that also fit, to see how sure each point and the score are.
The score is only shown for videos filmed from behind the court, and only when it is very
likely to be within one point. Otherwise the timeline says why it is hidden, without numbers.

It counts from the start of the video: a video that starts mid-game gives the points
played in the video, not the game's score.
"""
from __future__ import annotations

import itertools
import logging
import os

import cv2
import numpy as np

from .court import COURT_L, COURT_W, NET_Y, Court

log = logging.getLogger("mv.scoring")

# Showing rules. Angle and confidence were set on hand-marked clips (Dec 2026); the last two
# are common-sense limits that no test clip has exercised.
MAX_ANGLE = 20.0        # degrees the centre line may lean; behind-court clips are 0-3, side views 48+
MIN_CONFIDENCE = 0.80   # chance that the final score is within one point
SURE_POINT = 0.90       # a point's winner counts as sure from here
MIN_POINTS = 8
EXTRA_POINTS = 3        # this many points after a finished game means there is a second game

# How often each clue is right, and how often a point is missed in a long gap.
P_TEAM, P_COURT, P_MISS = 0.97, 0.93, 0.12
# Games are to 11, win by 2. Nobody usually plays on after that, and a video that runs on after the
# last point has usually caught the end of the game. Both are only leanings, so clips and videos of
# several games still work. A video that stops during or right after a rally says nothing about the
# score, with one exception: when that rally was played on game point, the game most likely ended there.
GAME_TO = 11
P_PLAY_ON, P_UNFINISHED = 0.05, 0.05
RUNS_ON = 5.0           # seconds of video left after the last point
P_ENDED_IT = 0.90       # the video stops right after a game-point rally: chance that the server won it
# How the point ended -> did the last hitter win it. Learned from two hand-marked matches:
# constant, landed in, landed out, own side, bounced twice, ball beyond the net afterwards.
END_WEIGHTS = np.array([-0.74638, 0.44414, -0.72066, -0.21298, 0.31602, 0.81537])
SAMPLES = 800


def enabled() -> bool:
    return os.getenv("VISION_SCORE", "0") == "1"


def camera_angle(court: Court) -> float:
    """How far the court's centre line leans in the picture. 0 = straight behind the court."""
    (x0, y0), (x1, y1) = court.to_image([[COURT_W / 2, 0], [COURT_W / 2, COURT_L]])
    return abs(float(np.degrees(np.arctan2(x1 - x0, y1 - y0))))


# ----- the players' places -----

def _positions(tracks):
    """pid -> frame -> (court x, court y, box)"""
    return {pid: {int(k): (float(o.court[0]), float(o.court[1]), [float(v) for v in o.box]) for k, o in tr.items()}
            for pid, tr in tracks.items()}


def _clothes(im, box):
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    out = []
    for top, bottom in ((.18, .5), (.5, .75)):  # shirt, shorts
        c = im[max(0, int(y0 + top * h)):max(0, int(y0 + bottom * h)),
               max(0, int(x0 + .25 * w)):max(0, int(x0 + .75 * w))]
        if c.size < 30:
            return None
        lab = cv2.cvtColor(c, cv2.COLOR_BGR2LAB).reshape(-1, 3)
        out += list(np.median(lab, 0).astype(float) * [.5, 1, 1])
    return np.array(out)


def _fix_partner_names(path, frame_step, pos, fps, every=6):
    """Partners who cross can swap names in tracking, which would swap the server too.
    Put them back by clothing colour (this only changes the names used for scoring)."""
    ks = sorted(set().union(*(pos[p] for p in pos)))
    if not ks:
        return pos
    ks = np.array(ks)
    at = np.unique(np.searchsorted(ks, np.arange(ks[0], ks[-1], every)).clip(0, len(ks) - 1))
    want = set(ks[at].tolist())
    looks = {p: {} for p in pos}
    cap = cv2.VideoCapture(path)
    i = 0
    while cap.grab():
        k, rest = divmod(i, frame_step)
        i += 1
        if rest or k not in want:
            continue
        ok, im = cap.retrieve()
        if not ok:
            continue
        for p in pos:
            if k in pos[p]:
                v = _clothes(im, pos[p][k][2])
                if v is not None:
                    looks[p][k] = v
    cap.release()

    pos = dict(pos)
    for team in "AB":
        a, b = team + "1", team + "2"
        if len(looks[a]) < 50 or len(looks[b]) < 50:
            continue
        keys = [(k, p) for p in (a, b) for k in looks[p]]
        M = np.array([looks[p][k] for k, p in keys])
        is_a = np.array([p == a for _, p in keys])
        centre = [np.median(M[is_a], 0), np.median(M[~is_a], 0)]
        for _ in range(20):
            z = np.linalg.norm(M - centre[0], axis=1) - np.linalg.norm(M - centre[1], axis=1)
            g = z < 0
            if g.sum() < 30 or (~g).sum() < 30:
                break
            centre = [np.median(M[g], 0), np.median(M[~g], 0)]
        apart = np.linalg.norm(centre[0] - centre[1])
        spread = np.median(np.minimum(np.linalg.norm(M - centre[0], axis=1), np.linalg.norm(M - centre[1], axis=1)))
        if apart < 2.5 * spread:
            continue  # dressed too much alike to tell
        vote = {}  # > 0: the names are right
        for (k, p), v in zip(keys, z):
            vote[k] = vote.get(k, 0) + np.clip(-v / max(spread, 3), -2, 2) * (1 if p == a else -1)
        T = sorted(vote)
        # smooth over time: changing between "right" and "swapped" has a cost
        V, back = [0., 0.], []
        for k in T:
            u, bk = [], []
            for st in (0, 1):
                stay, change = V[st], V[1 - st] - 30.
                bk.append(1 - st if change > stay else st)
                u.append(max(stay, change) + (vote[k] if st == 0 else -vote[k]))
            V = u
            back.append(bk)
        st = int(V[1] > V[0])
        swapped = [0] * len(T)
        for i in range(len(T) - 1, -1, -1):
            swapped[i] = st
            st = back[i][st]
        swapped = np.array(swapped)
        if swapped.mean() > .5:
            swapped = 1 - swapped
        T = np.array(T)
        new = {a: {}, b: {}}
        for p, other in ((a, b), (b, a)):
            for k, v in pos[p].items():
                new[other if swapped[min(np.searchsorted(T, k), len(T) - 1)] else p][k] = v
        pos.update(new)
    return pos


# ----- finding serves -----

def _lineups(pos, n_frames, fps, weak=False):
    """Stretches where the players stand as for a serve: one pair back at the baseline, the
    other with one player up and one back. -> (team, from, to, mostly weak)"""
    T = np.arange(0, n_frames, 6)
    ids = list(pos)
    Y = np.full((len(ids), len(T)), np.nan)
    for i, p in enumerate(ids):
        for j, k in enumerate(T):
            for q in (0, -2, 2, -4, 4):
                if k + q in pos[p]:
                    Y[i, j] = pos[p][k + q][1]
                    break
    runs = []
    for j, t in enumerate(T / fps):
        depth = {tm: [Y[i, j] - NET_Y for i, p in enumerate(ids) if p[0] == tm and Y[i, j] == Y[i, j]] for tm in "AB"}
        label, is_weak = None, False
        for sv, rc in (("A", "B"), ("B", "A")):
            a, b = depth[sv], depth[rc]
            if not a or not b or len(set(np.sign(a))) > 1 or len(set(np.sign(b))) > 1 or np.sign(a[0]) == np.sign(b[0]):
                continue
            a, b = np.abs(a), np.abs(b)
            if a.min() > 18.5 and ((len(b) == 2 and b.min() < 16.5 and b.max() > 17.5)
                                   or (len(b) == 1 and b[0] < 16.5)):
                label = sv
            elif weak and len(a) == 2 and a.min() > 18.5 and len(b) == 1 and label is None:
                label, is_weak = sv, True
        if label is None:
            continue
        if runs and runs[-1][0] == label and t - runs[-1][2] < 1.1:
            runs[-1][2] = t
            runs[-1][3] += 1
            runs[-1][4] += is_weak
        else:
            runs.append([label, t, t, 1, int(is_weak)])
    return [(r[0], r[1], r[2], r[4] > .5 * r[3]) for r in runs if r[3] >= 4 and r[2] - r[1] >= .8]


def _rally_clues(rallies, hits, events, held, ball, pos, fps, court):
    """For every tracked rally: which end served, and how the point seemed to end."""
    out = []
    for r in rallies:
        H = [h for h in hits if h["rally"] == r["n"]]
        if not H:
            continue
        s, last = H[0]["k"] / fps, H[-1]
        place = {}
        for p, v in pos.items():
            ks = [k for k in range(int((s - 1.2) * fps), int((s + .2) * fps)) if k in v]
            if ks:
                place[p] = np.median([v[k][:2] for k in ks], 0)
        near = {p: q[1] > NET_Y for p, q in place.items()}
        dn = min([abs(q[1] - NET_Y) for p, q in place.items() if near[p]] or [24])
        df = min([abs(q[1] - NET_Y) for p, q in place.items() if not near[p]] or [24])
        near_serves = dn > df  # the serving side has nobody up at the net
        sv = [p for p in pos if near.get(p) == near_serves]
        rc = [p for p in pos if near.get(p) == (not near_serves)]
        team = sv[0][0] if sv else ("B" if rc[0][0] == "A" else "A") if rc else None

        near_hit = last["o"].court[1] > NET_Y
        sg, t0 = (-1 if near_hit else 1), last["k"] / fps
        land = []  # feet beyond the net from the hitter, and x
        for e in events:
            if e["kind"] == "bounce" and not held[e["k"]] and t0 + .12 < e["k"] / fps < t0 + 2.6:
                x, y = court.to_court([[e["x"], e["y"]]])[0]
                land.append(((y - NET_Y) * sg, x))
        inn = out_ = own = 0
        if land:
            d, x = land[0]
            if d < 2:
                own = 1
            elif d <= 22.8 and -.8 <= x <= 20.8:
                inn = 1
            else:
                out_ = 1
        two = inn and sum(d > 2 for d, _ in land) >= 2
        k0 = int((t0 + .6) * fps)
        after = [court.to_court([b])[0] for b in ball[k0:k0 + int(1.2 * fps)] if b[0] == b[0]]
        beyond = np.mean([(q[1] - NET_Y) * sg > 0 for q in after]) if after else .5
        out.append(dict(start=r["start"], end=r["end"], s=s, near_serves=near_serves, team=team, near_hit=near_hit,
                        margin=abs(dn - df), x=[1, inn, out_, own, float(two), beyond - .5]))
    return out


def _find_points(pos, rallies, fps, n_frames, ball, court):
    by = np.full(len(ball), np.nan)
    seen = np.isfinite(ball[:, 0])
    if seen.any():
        by[seen] = court.to_court(ball[seen])[:, 1] - NET_Y

    def candidates(runs):
        out = []
        for team, a, z, weak in runs:
            side = np.sign(np.nanmedian([pos[p][q][1] - NET_Y for p in pos if p[0] == team
                                         for q in range(int(a * fps), int(z * fps) + 1) if q in pos[p]]))
            w = by[max(0, int((z - 3.4) * fps)):int((z + 1.2) * fps)] * side
            w = w[np.isfinite(w)]
            i = np.where(w > 6)[0]
            cross = len(i) > 0 and (w[i[0]:] < -6).sum() >= 2
            out.append(dict(team=team, a=a, z=z, side=side, cross=cross, len=z - a, weak=weak, maybe=not cross))
        return out

    P, Q = candidates(_lineups(pos, n_frames, fps)), []
    for p in P:
        if not p["cross"]:
            continue
        if Q and Q[-1]["team"] == p["team"] and p["a"] - Q[-1]["z"] < 3.5:
            if min(p["len"], Q[-1]["len"]) >= 5 and p["a"] - Q[-1]["z"] >= 1.5:
                Q[-1]["maybe"] = True
                Q.append(p)
            else:  # still the same wait
                Q[-1] = dict(p, a=Q[-1]["a"], len=max(p["len"], Q[-1]["len"]))
            continue
        Q.append(p)
    # tracked rallies without a line-up: keep them if one side clearly served
    for r in rallies:
        if r["margin"] < 8 or r["team"] is None or any(p["a"] - 1 < r["end"] and p["z"] > r["start"] - 3 for p in Q):
            continue
        Q.append(dict(team=r["team"], a=r["s"] - 2, z=r["s"] + 1.8, side=1 if r["near_serves"] else -1, cross=True,
                      len=3, weak=False, maybe=False))

    def free(p):
        return not any(p["a"] - 3 < q["z"] and p["z"] + 3 > q["a"] for q in Q)

    for p in P:
        if not p["cross"] and p["len"] >= 5 and free(p):
            Q.append(p)
    for p in candidates(_lineups(pos, n_frames, fps, weak=True)):
        if p["weak"] and p["cross"] and free(p):
            Q.append(p)
    return sorted(Q, key=lambda p: p["z"])


def _median_place(track, k0, k1, least):
    v = [track[k][:2] for k in range(k0, k1) if k in track]
    return np.median(v, 0) if len(v) > least else None


def _describe(Q, pos, rallies, fps, ball):
    """What each serve looked like: team, court, and signs of which partner served."""
    out = []
    for i, p in enumerate(Q):
        z, team = p["z"], p["team"]
        pair = (team + "1", team + "2")
        other = "B" if team == "A" else "A"
        # Serving court, from where the receivers stand
        t0, t1 = max(p["a"], z - 3.2), max(p["a"] + .4, z - 1.0)
        rec = [_median_place(pos[q], int(t0 * fps), int(t1 * fps) + 1, 0) for q in pos if q[0] == other]
        rec = [q for q in rec if q is not None]
        from_court = None
        if rec:
            q = max(rec, key=lambda q: abs(q[1] - NET_Y))
            deep = abs(q[1] - NET_Y) > 17.5
            right = (q[0] > COURT_W / 2) == (p["side"] < 0)
            from_court = "R" if right == deep else "L"
        # How close the ball was to each partner just before the serve
        dist = []
        for q in pair:
            v, d = pos[q], []
            for k in range(int((z - 3.6) * fps), int((z - .6) * fps)):
                if k in v and 0 <= k < len(ball) and np.isfinite(ball[k, 0]):
                    x0, y0, x1, y1 = v[k][2]
                    bx, by = ball[k]
                    d.append(np.hypot(max(x0 - bx, 0, bx - x1), max(y0 - by, 0, by - y1)) / (y1 - y0))
            dist.append(np.mean(np.sort(d)[:12]) if len(d) >= 5 else None)
        # Where each partner stood
        mid = [_median_place(pos[q], int((z - 2.5) * fps), int((z - 1) * fps), 8) for q in pair]
        ys = [m[1] for m in mid if m is not None]
        early = [_median_place(pos[q], int((z - 4.5) * fps), int((z - 3) * fps), 5) for q in pair]

        s = dict(team=team, court=from_court, dist=dist, t=z - 1.8, end=z + 2, a=p["a"],
                 near=bool(np.mean(ys) > NET_Y) if ys else True,
                 stood=[None if m is None else float(m[0]) - COURT_W / 2 for m in early],
                 p_false=.6 if p["maybe"] or p["weak"] else .4 if p["len"] < 2.5 else .03,
                 server_hit_last=None, x=[1, 0, 0, 0, 0, 0])
        nxt = Q[i + 1]["a"] if i + 1 < len(Q) else 1e9
        mine = [r for r in rallies if r["start"] < min(z + 3, nxt)
                and (r["end"] > z - .6 or (p["len"] > 2.5 and r["start"] > max(p["a"] - 1, z - 8)))]
        if mine:
            r = mine[-1]
            s.update(end=r["end"], x=r["x"], server_hit_last=r["near_hit"] == (p["side"] > 0))
        out.append(s)
    for s, nx in zip(out, out[1:]):
        if s["server_hit_last"] is None and nx["a"] - s["t"] - 1.8 < 3:
            s["p_false"] = max(s["p_false"], .6)
    return out


# ----- the serving rules -----
# State: serving team, first or second server, which partner serves, A's score, B's score.
# Once play goes on after a finished game only odd or even matters: those scores are FOLD or FOLD + 1.
FOLD = 100
PARTNER = {"1": "2", "2": "1"}


def _game_over(a, b):
    return a < FOLD and max(a, b) >= GAME_TO and abs(a - b) >= 2


def _court_of(s, starts):
    even = (s[3] if s[0] == "A" else s[4]) % 2 == 0
    return "R" if (s[2] == starts[s[0]]) == even else "L"


def _step(s, win, starts):
    """-> (state after this point, True if the point was played after the game was over)"""
    t, num, pl, a, b = s
    after = _game_over(a, b)
    if after or a >= FOLD or max(a, b) > 2 * GAME_TO:
        a, b = FOLD + a % 2, FOLD + b % 2
    if win:
        a, b = a + (t == "A"), b + (t == "B")
        if a >= FOLD:
            a, b = FOLD + a % 2, FOLD + b % 2
        return (t, num, pl, a, b), after
    if num == 1:
        return (t, 2, PARTNER[pl], a, b), after
    o = "B" if t == "A" else "A"
    even = (a if o == "A" else b) % 2 == 0
    return (o, 1, starts[o] if even else PARTNER[starts[o]], a, b), after


class _Rules:
    """Every step the serving rules allow, as arrays sorted by the state they lead to."""

    def __init__(self, e1, e2):
        starts = {"A": e1, "B": e2}
        self.first = [(t, num, pl, 0, 0) for t in "AB" for num in (1, 2) for pl in "12"]
        index, todo, rows = {s: i for i, s in enumerate(self.first)}, list(self.first), []

        def at(s):
            if s not in index:
                index[s] = len(index)
                todo.append(s)
            return index[s]

        while todo:
            s = todo.pop()
            i = index[s]
            rows.append((i, i, -1, -1, 0))                  # not a point
            for win in (1, 0):
                s2, after = _step(s, win, starts)
                rows.append((at(s2), i, win, -1, after))    # a point
                for w2 in (1, 0):                           # a point, then one the tracking missed
                    s3, after2 = _step(s2, w2, starts)
                    rows.append((at(s3), i, win, w2, after + after2))
        self.states = sorted(index, key=index.get)
        self.dst, self.src, self.win, self.missed, after = np.array(sorted(rows)).T
        self.play_on = after * np.log(P_PLAY_ON)
        self.group = np.flatnonzero(np.r_[True, np.diff(self.dst) > 0])
        self.stop = np.r_[self.group[1:], len(self.dst)]
        self.team = np.array([s[0] == "A" for s in self.states])
        self.one = np.array([s[2] == "1" for s in self.states])
        self.right = np.array([_court_of(s, starts) == "R" for s in self.states])
        self.end = np.array([0. if _game_over(*s[3:]) else np.log(P_UNFINISHED) for s in self.states])
        self.starts = starts
        # the serving team wins the game if it wins this point
        self.game_point = np.array([not _game_over(*s[3:]) and _game_over(*_step(s, True, starts)[0][3:])
                                    for s in self.states])


_RULES = {}


def _rules(e1, e2):
    if (e1, e2) not in _RULES:
        _RULES[e1, e2] = _Rules(e1, e2)
    return _RULES[e1, e2]


def _standing(v, other):
    """How much this partner's place looks like the server's (v: feet towards the serving court)."""
    if v is None:
        return 1 if other is not None and other < -1.5 else -1
    z = 2 * np.tanh((v + .5) / 1.5)
    return z - 2 if other is not None and other > 1.2 and v > other + 1.5 else z


def _partner1_served(q, court):
    """Log-odds that partner 1 served, if the serve came from this court."""
    sg = 1 if (court == "R") == q["near"] else -1
    a, b = [None if v is None else v * sg for v in q["stood"]]
    x, y = q["dist"]
    near_ball = 0 if x is None or y is None else float(np.clip((y - x) * 1.5, -1.2, 1.2))
    return _standing(a, b) - _standing(b, a) + .5 * near_ball


def _weights(points, r):
    """For every point: the log-chance of each step in the rules."""
    out = []
    for i, q in enumerate(points):
        gap = points[i + 1]["t"] - q["end"] if i + 1 < len(points) else 0
        missed = np.log(P_MISS if gap > 12 else 1e-4) + np.log(.5)
        hitter_won = 1 / (1 + np.exp(-np.dot(q["x"], END_WEIGHTS))) if q["server_hit_last"] is not None else .5
        p_win = hitter_won if q["server_hit_last"] else 1 - hitter_won
        odds = np.where(r.right, _partner1_served(q, "R"), _partner1_served(q, "L"))
        same = r.team == (q["team"] == "A")
        fit = np.where(same, np.log(P_TEAM) - np.log(1 + np.exp(np.where(r.one, -odds, odds))),
                       np.log(1 - P_TEAM) + np.log(.5))
        if q["court"]:
            fit = fit + np.where(r.right == (q["court"] == "R"), np.log(P_COURT), np.log(1 - P_COURT))
        point = np.log(1 - q["p_false"]) + fit[r.src] + np.log(np.where(r.win == 1, p_win, 1 - p_win))
        out.append(np.where(r.win < 0, np.log(q["p_false"]) + 3 * np.log(.5),
                            point + np.where(r.missed >= 0, missed, 0) + r.play_on))
    return out


def _lse(v):
    m = v.max()
    return m + np.log(np.exp(v - m).sum())


def _pick(r, W, T, j, choose):
    """Walk back from state j: at each point `choose` one of the steps leading there."""
    path = []
    for i in range(len(W) - 1, -1, -1):
        a, b = r.group[j], r.stop[j]
        k = a + choose(T[i][r.src[a:b]] + W[i][a:b])
        s, win, extra = r.states[r.src[k]], None if r.win[k] < 0 else bool(r.win[k]), None
        if r.missed[k] >= 0:
            extra = (_step(s, win, r.starts)[0], bool(r.missed[k]))
        path.append((s, win, extra))
        j = r.src[k]
    return path[::-1]


def _decode(points, duration, n_samples=SAMPLES, seed=0):
    """-> (most likely match, other matches drawn by how likely they are). A match is a list
    of (state at the serve, server won, missed point after it); won is None = not a point."""
    best, tables = None, []
    last = max([q["end"] for q in points if q["p_false"] < .5], default=0)
    ran_on = duration - last >= RUNS_ON
    sure_ones = [i for i, q in enumerate(points) if q["p_false"] < .5]
    last_i = max(sure_ones, key=lambda i: points[i]["end"]) if sure_ones and not ran_on else None
    for e in itertools.product("12", "12"):
        r = _rules(*e)
        W = _weights(points, r)
        if last_i is not None:
            here = r.game_point[r.src] & (r.missed < 0)
            W[last_i] = W[last_i] + np.where(here & (r.win == 1), np.log(2 * P_ENDED_IT), 0) \
                + np.where(here & (r.win == 0), np.log(2 * (1 - P_ENDED_IT)), 0)
        first = np.full(len(r.states), -np.inf)
        first[:len(r.first)] = np.where(r.right[:len(r.first)], 0, np.log(.2))
        V, S = [first], [first]    # best single match; all matches together
        for w in W:
            V.append(np.maximum.reduceat(V[-1][r.src] + w, r.group))
            S.append(np.logaddexp.reduceat(S[-1][r.src] + w, r.group))
        if ran_on:
            V[-1], S[-1] = V[-1] + r.end, S[-1] + r.end
        if best is None or V[-1].max() > best[0]:
            best = (V[-1].max(), _pick(r, W, V, int(V[-1].argmax()), lambda v: int(np.argmax(v))))
        tables.append((_lse(S[-1]), r, W, S))

    rng = np.random.default_rng(seed)

    def draw(v):
        p = np.exp(v - _lse(v))
        return int(rng.choice(len(p), p=p / p.sum()))

    which = [draw(np.array([t[0] for t in tables])) for _ in range(n_samples)]
    return best[1], [_pick(r, W, S, draw(S[-1]), draw) for _, r, W, S in (tables[e] for e in which)]


def _winner(state, win):
    if win is None:
        return None
    return state[0] if win else ("B" if state[0] == "A" else "A")


def _final(path):
    sc = {"A": 0, "B": 0}
    for s, win, extra in path:
        if win:
            sc[s[0]] += 1
        if extra and extra[1]:
            sc[extra[0][0]] += 1
    return sc


def _point_list(points, path, drawn, duration):
    out, sc = [], {"A": 0, "B": 0}

    def add(t, end, seen, state, win, conf):
        if win:
            sc[state[0]] += 1
        out.append({"n": len(out) + 1, "t": round(float(t), 2), "end": round(float(end), 2), "seen": seen,
                    "server": state[0] + state[2], "serverNumber": state[1], "winner": _winner(state, win),
                    "scored": bool(win), "score": dict(sc), "confidence": round(float(conf), 2),
                    "sure": bool(conf >= SURE_POINT)})

    for i, (q, (state, win, extra)) in enumerate(zip(points, path)):
        if win is None:
            continue
        nxt = points[i + 1]["t"] if i + 1 < len(points) else duration
        end = min(max(q["end"], q["t"] + .5), max(nxt, q["t"] + .5))
        add(q["t"], end, True, state, win, np.mean([_winner(*d[i][:2]) == _winner(state, win) for d in drawn]))
        if extra:
            t = (end + nxt) / 2
            add(t, (t + nxt) / 2, False, *extra,
                np.mean([bool(d[i][2]) and _winner(*d[i][2]) == _winner(*extra) for d in drawn]))
    return out


def _several_games(points):
    """True when play goes on well after somebody has won a game to 11 by two."""
    for i, p in enumerate(points):
        a, b = p["score"]["A"], p["score"]["B"]
        if max(a, b) >= 11 and abs(a - b) >= 2:
            return len(points) - i - 1 > EXTRA_POINTS
    return False


def estimate_score(path, frame_step, tracks, players, hits, events, held, ball, rallies, fps, n_frames, corners):
    """The timeline's "score" entry. The numbers are left out when it is not shown."""
    court = Court(corners)
    angle = camera_angle(court)
    result = {"version": 1, "estimated": True, "shown": False, "reason": "ok", "confidence": None,
              "cameraAngle": round(angle, 1), "final": None, "points": []}

    def hide(reason):
        result["reason"] = reason
        return result

    if angle > MAX_ANGLE:
        return hide("camera_angle")
    if held is None:  # needs the ball tracker the rules were tested with
        return hide("no_ball")
    if sorted(p["id"] for p in players) != ["A1", "A2", "B1", "B2"]:
        return hide("not_doubles")
    pos = _positions(tracks)
    if len(pos) != 4 or not all(pos.values()):
        return hide("not_doubles")
    ball = np.asarray(ball, float)
    pos = _fix_partner_names(path, frame_step, pos, fps)
    clues = _rally_clues(rallies, hits, events, held, ball, pos, fps, court)
    points = _describe(_find_points(pos, clues, fps, n_frames, ball, court), pos, clues, fps, ball)
    if len(points) < MIN_POINTS:
        return hide("too_few_points")
    best, drawn = _decode(points, n_frames / fps)
    final = _final(best)
    finals = [_final(d) for d in drawn]
    result["confidence"] = round(float(np.mean([max(abs(f[c] - final[c]) for c in "AB") <= 1 for f in finals])), 3)
    listed = _point_list(points, best, drawn, n_frames / fps)
    log.info("estimated score %s from %d points, confidence %.2f, camera angle %.0f",
             final, len(listed), result["confidence"], angle)
    if len(listed) < MIN_POINTS:
        return hide("too_few_points")
    if _several_games(listed):
        return hide("several_games")
    if result["confidence"] < MIN_CONFIDENCE:
        return hide("low_confidence")
    result.update(shown=True, final=final, points=listed, finished=_game_over(final["A"], final["B"]))
    return result
