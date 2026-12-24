"""Playing or resting? Judged from the four players as well as the ball.

The ball is often lost (small, far away, hidden, side-on cameras), and rallies found from
the ball alone were missed about half the time. The players give it away: they line up to
serve, move up to the net, hold there, then walk back. A small linear model weighs those
signs with the ball every 0.2 s, and a smoothing pass turns that into rallies.

The weights in play_weights.json were fitted on hand-marked games (Dec 2026). Doubles only.
"""
from __future__ import annotations

import json
import os
import warnings

import numpy as np

from .court import NET_Y

STEP_S = 0.2
SHIFTS_S = (-4, -2, 2, 4, 7)  # the model also looks at the signs this far before and after
SWITCH_COST = 4.0             # how much evidence it takes to start or end a rally
MIN_PLAY_S, MIN_REST_S = 2.0, 1.0
START_EARLY_S = 0.5  # calling a rally on a little early beats missing the serve
UNSURE_P, UNSURE_S = 0.2, 2.0  # a rest that looks this much like play, for this long, is "not sure"
_WEIGHTS = os.path.join(os.path.dirname(__file__), "play_weights.json")


def lineups(depth, team, T):
    """Stretches where the players stand as for a serve: one pair back at the baseline, the
    other with one player up and one back. depth: signed feet from the net, player x time."""
    runs = []
    for j, t in enumerate(T):
        label = None
        for sv, rc in (("A", "B"), ("B", "A")):
            a = [depth[i, j] for i in range(len(team)) if team[i] == sv and np.isfinite(depth[i, j])]
            b = [depth[i, j] for i in range(len(team)) if team[i] == rc and np.isfinite(depth[i, j])]
            if not a or not b or len(set(np.sign(a))) > 1 or len(set(np.sign(b))) > 1 or np.sign(a[0]) == np.sign(b[0]):
                continue
            a, b = np.abs(a), np.abs(b)
            if a.min() > 18.5 and b.min() < 16.5 and (len(b) == 1 or b.max() > 17.5):
                label = sv
        if label is None:
            continue
        if runs and runs[-1][0] == label and t - runs[-1][2] < 1.1:
            runs[-1][2] = t
            runs[-1][3] += 1
        else:
            runs.append([label, t, t, 1])
    return [(a, z) for _, a, z, n in runs if n >= 4 and z - a >= .8]


def _spread(times, m, secs):
    """How many of these moments lie within `secs` of each step."""
    out, r = np.zeros(m), int(round(secs / STEP_S))
    for t in times:
        j = int(t / STEP_S)
        out[max(0, j - r):j + r + 1] += 1
    return np.minimum(out, 3)


def signs(tracks, ball, activity, hits, court, fps, n_frames):
    """-> (times, one row of signs per time)"""
    T = np.arange(0, n_frames / fps, STEP_S)
    m = len(T)
    ids = sorted(tracks)
    places = []
    for p in ids:
        ks = np.array(sorted(tracks[p]))
        xy = np.full((m, 2), np.nan)
        if len(ks):
            v = np.array([tracks[p][k].court[:2] for k in ks], float)
            tt = ks / fps
            for j in range(2):
                xy[:, j] = np.interp(T, tt, v[:, j])
            i = np.searchsorted(tt, T).clip(0, len(tt) - 1)
            xy[np.minimum(abs(tt[i] - T), abs(tt[(i - 1).clip(0)] - T)) > .5] = np.nan
        pad = np.pad(xy, ((2, 2), (0, 0)), mode="edge")
        places.append(np.nanmedian(np.stack([pad[i:i + m] for i in range(5)]), 0))

    q = int(round(.5 / STEP_S))

    def rate(x):
        g = np.full(m, np.nan)
        if m > 2 * q:
            g[q:-q] = (x[2 * q:] - x[:-2 * q]) / (2 * q * STEP_S)
        return np.clip(g, -15, 15)

    team = [p[0] for p in ids]
    raw = np.array([x[:, 1] - NET_Y for x in places])
    depth = np.clip(np.abs(raw), 0, 30)
    speed = np.array([np.hypot(rate(x[:, 0]), rate(x[:, 1])) for x in places])
    closing = np.array([-rate(d) for d in depth])
    side = []
    for tm in "AB":
        w = [i for i, x in enumerate(team) if x == tm]
        side.append((np.fmin.reduce(depth[w]), np.fmax.reduce(depth[w]), np.nanmean(speed[w], 0),
                     np.nanmean(closing[w], 0), np.isfinite(depth[w]).sum(0) / 2.))
    a, b = side
    F = []
    for i in range(4):  # the larger and the smaller of the two teams, so team names don't matter
        F += [np.fmax(a[i], b[i]), np.fmin(a[i], b[i])]
    F.append(np.fmin(a[4], b[4]))
    F.append((np.fmax(a[1], b[1]) < 13).astype(float))  # everybody up at the net

    inside, since, until = np.zeros(m), np.full(m, 99.), np.full(m, 99.)
    for s, z in lineups(raw, team, T):
        inside[(T >= s) & (T <= z)] = 1
        j = T > z
        since[j] = T[j] - z
        j = T < s
        until[j] = np.minimum(until[j], s - T[j])
    F.append(inside)
    F += [((since >= lo) & (since < hi)).astype(float) for lo, hi in ((0, 2), (2, 5), (5, 9), (9, 15), (25.0001, 1e9))]
    F += [((until >= lo) & (until < hi)).astype(float) for lo, hi in ((0, 1.5), (1.5, 4), (4, 8))]

    ball = np.asarray(ball, float)
    seen = np.isfinite(ball[:, 0])
    k = (T * fps).astype(int).clip(0, len(ball) - 1)
    F.append(np.asarray(activity, float)[k])
    c, f1 = np.r_[0, np.cumsum(seen)], int(fps)
    F.append((c[(k + f1).clip(0, len(ball))] - c[(k - f1).clip(0)]) / (2 * f1))
    F.append(_spread([h["k"] / fps for h in hits], m, 1.4))
    end = np.zeros(len(ball))  # which end of the court the ball is over
    if seen.any():
        y = court.to_court(ball[seen])[:, 1] - NET_Y
        end[seen] = np.where(np.abs(y) > 4, np.sign(y), 0)
    ks = np.nonzero(end)[0]
    F.append(_spread([v / fps for u, v in zip(ks[:-1], ks[1:]) if end[u] != end[v] and v - u < fps * 1.2], m, 1.6))

    F = np.array(F, float).T
    mid = np.nan_to_num(np.nanmedian(F, 0))
    F = np.where(np.isfinite(F), F, mid)
    return T, np.concatenate([F] + [F[(np.arange(m) + int(s / STEP_S)).clip(0, m - 1)] for s in SHIFTS_S], 1)


def chance(F, weights=None):
    if weights is None:
        with open(_WEIGHTS) as f:
            weights = json.load(f)
    z = np.clip((F - np.array(weights["mean"])) / np.array(weights["std"]), -4, 4) @ np.array(weights["w"]) + weights["b"]
    return 1 / (1 + np.exp(-z))


def _smooth(p):
    """Most likely playing/resting history when every change has a cost."""
    gain = 2 * STEP_S * np.log(np.clip(p, .02, .98) / np.clip(1 - p, .02, .98))
    half = SWITCH_COST / 2
    rest, play, back = 0., -half, []
    for g in gain:
        r = (rest, 0) if rest >= play - half else (play - half, 1)
        q = (play, 1) if play >= rest - half else (rest - half, 0)
        rest, play = r[0], q[0] + g
        back.append((r[1], q[1]))
    st, out = int(play > rest), np.zeros(len(p), int)
    for i in range(len(p) - 1, -1, -1):
        out[i] = st
        st = back[i][st]
    return out


def _runs(on, T):
    e = np.flatnonzero(np.diff(np.r_[0, np.asarray(on, int), 0]))
    return [[float(T[a]), float(T[min(b, len(T) - 1)])] for a, b in zip(e[::2], e[1::2])]


def find_play(tracks, ball, activity, hits, court, fps, n_frames, weights=None):
    """-> (rallies, not-sure stretches), both [[start_s, end_s]]. (None, []) when it can't judge."""
    if sorted(tracks) != ["A1", "A2", "B1", "B2"] or activity is None or not len(ball) or n_frames < 10 * fps:
        return None, []
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)  # all-NaN moments: nobody seen
        T, F = signs(tracks, ball, activity, hits, court, fps, n_frames)
    p = chance(F, weights)
    play = []
    for s in _runs(_smooth(p), T):
        if play and s[0] - play[-1][1] < MIN_REST_S:
            play[-1][1] = s[1]
        else:
            play.append(s)
    play = [[max(0.0, s[0] - START_EARLY_S), s[1]] for s in play if s[1] - s[0] >= MIN_PLAY_S]
    resting = np.ones(len(T), bool)
    for a, b in play:
        resting[(T >= a) & (T <= b)] = False
    unsure = [s for s in _runs(resting & (p > UNSURE_P), T) if s[1] - s[0] >= UNSURE_S]
    return play, unsure
