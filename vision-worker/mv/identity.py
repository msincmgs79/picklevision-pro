"""Turn tracker ids into stable players (A1, A2, B1, B2) for the whole match.

ByteTrack ids break whenever players cross or leave the frame. We stitch the
fragments into identities using clothing colour (appearance histogram), time
(one identity can't be in two places at once) and plausible movement speed,
then pair identities into teams by which half of the court they share.
Bystanders (mostly off court, or matching nobody) are dropped.

Teams change ends during a match (pickleball: between games and at the midpoint
of the last game). So the match is split into phases at changeovers (long gaps
where the players are off court or walking round the net, or several players
crossing the net), identities are stitched inside each phase, and phases are
linked to the same four people by clothing colour. Labels and colours follow
the people, not the side of the court.
"""
from __future__ import annotations

import itertools
from collections import defaultdict

import cv2
import numpy as np

from .court import NET_Y, on_court

MAX_SPEED_FT_S = 26.0  # ~8 m/s, faster than any player moves
CHANGEOVER_GAP_S = 12.0   # fewer than P players on court for this long = break / changeover
MIN_PHASE_S = 20.0        # shorter phases are merged into a neighbour


def _bhatt(a, b):
    if a is None or b is None:
        return 0.5
    return float(cv2.compareHist(a.astype(np.float32), b.astype(np.float32), cv2.HISTCMP_BHATTACHARYYA))


def _candidates(p1):
    by_tid = defaultdict(list)
    for o in p1.obs:
        by_tid[o.tid].append(o)
    cands = []
    for tid, ti in p1.tracks.items():
        if ti.n >= 6 and ti.n_on >= max(5, 0.5 * ti.n):
            on = sorted((o for o in by_tid[tid] if on_court(*o.court)), key=lambda o: o.k)
            if not on:
                continue
            hist = np.mean(ti.hists, 0) if ti.hists else None
            cands.append({"tid": tid, "obs": on, "hist": hist})
    return cands


def _piece(tid, obs, hist):
    return {"tid": tid, "obs": obs, "frames": np.array([o.k for o in obs]), "hist": hist, "n": len(obs)}


def _player_count(cands, n_frames, seg_every):
    nseg = n_frames // seg_every + 2
    cnt = np.zeros(nseg, int)
    for c in cands:
        segs = np.unique([o.k // seg_every for o in c["obs"]])
        cnt[segs] += 1
    return cnt


def _phases(cands, P, n_frames, seg_every, proc_fps, all_tracks=None):
    """Split the match at changeovers. Returns (phases, crossings): frame ranges, and per
    boundary the number of people seen walking from one end to the other."""
    seg_fps = proc_fps / seg_every
    cnt = _player_count(cands, n_frames, seg_every)
    nseg = len(cnt)
    low = (cnt < P).astype(float)
    win = max(1, int(round(4 * seg_fps)))
    low_s = np.convolve(low, np.ones(win) / win, mode="same") > 0.6
    cuts = []  # (seg_start, seg_end) windows that separate phases
    i = 0
    while i < nseg:
        if low_s[i]:
            j = i
            while j < nseg and low_s[j]:
                j += 1
            if (j - i) / seg_fps >= CHANGEOVER_GAP_S:
                cuts.append((i, j))
            i = j
        else:
            i += 1
    # Net crossings: a track seen clearly on one side, then the other. Two or more
    # within 40 s = the players walking round the net at a changeover.
    cross = []
    for obs in (all_tracks or [c["obs"] for c in cands]):
        side = [(o.k, o.court[1]) for o in obs if abs(o.court[1] - NET_Y) > 5 and -12 < o.court[0] < 32]
        for (k0, y0), (k1, y1) in zip(side, side[1:]):
            if (y0 < NET_Y) != (y1 < NET_Y):
                cross.append((k0 + k1) // 2 // seg_every)
    cross.sort()
    span = int(40 * seg_fps)
    for a in range(len(cross)):
        group = [x for x in cross[a:] if x - cross[a] <= span]
        if len(group) >= 2:
            cuts.append((group[0], group[-1] + 1))
    if not cuts:
        return [(0, n_frames)], []
    cuts.sort()
    merged = [list(cuts[0])]
    for a, b in cuts[1:]:
        if a <= merged[-1][1] + int(5 * seg_fps):
            merged[-1][1] = max(merged[-1][1], b)
        else:
            merged.append([a, b])
    bounds = [0] + [((a + b) // 2) * seg_every for a, b in merged] + [n_frames]
    phases = [(bounds[i], bounds[i + 1]) for i in range(len(bounds) - 1) if bounds[i + 1] > bounds[i]]
    # Merge phases that are too short to hold a stable set of players.
    min_k = MIN_PHASE_S * proc_fps
    changed = True
    while changed and len(phases) > 1:
        changed = False
        for i, (a, b) in enumerate(phases):
            if b - a < min_k:
                if i == 0:
                    phases[0:2] = [(a, phases[1][1])]
                elif i == len(phases) - 1:
                    phases[-2:] = [(phases[-2][0], b)]
                else:
                    left = phases[i - 1][1] - phases[i - 1][0]
                    right = phases[i + 1][1] - phases[i + 1][0]
                    if left <= right:
                        phases[i - 1:i + 1] = [(phases[i - 1][0], b)]
                    else:
                        phases[i:i + 2] = [(a, phases[i + 1][1])]
                changed = True
                break
    crossings = []
    for (a, b), (a2, _) in zip(phases, phases[1:]):
        lo, hi = (b - 60 * proc_fps) / seg_every, (b + 60 * proc_fps) / seg_every
        crossings.append(len([x for x in cross if lo <= x <= hi]))
    return phases, crossings


def _stitch(pieces, P, n_frames, seg_every, proc_fps):
    """Stitch tracker fragments within one phase into up to P identities."""
    if not pieces:
        return []
    length = {id(c): c["n"] for c in pieces}
    present = defaultdict(list)
    for c in pieces:
        for k in np.unique(c["frames"] // seg_every):
            present[int(k)].append(c)
    best_k, best_score = None, -1
    for k, cs in present.items():
        if len(cs) >= P:
            sc = sum(sorted((length[id(c)] for c in cs), reverse=True)[:P])
            if sc > best_score:
                best_k, best_score = k, sc
    if best_k is None:
        best_k = max(present, key=lambda k: (len(present[k]), sum(length[id(c)] for c in present[k])))
    seeds = sorted(present[best_k], key=lambda c: -c["n"])[:P]
    seed_ids = {id(c) for c in seeds}

    nseg = n_frames // seg_every + 2
    ids = []
    for c in seeds:
        occ = np.zeros(nseg, bool)
        occ[(c["frames"] // seg_every).astype(int)] = True
        ids.append({"pieces": [c], "occ": occ, "hist": c["hist"], "w": c["n"], "obs": list(c["obs"])})

    def nearest_obs(ident, k):
        if "ks" not in ident:
            ident["obs"].sort(key=lambda o: o.k)
            ident["ks"] = np.array([o.k for o in ident["obs"]])
        ks = ident["ks"]
        if len(ks) == 0:
            return None
        j = int(np.searchsorted(ks, k))
        js = [x for x in (j - 1, j) if 0 <= x < len(ks)]
        return ident["obs"][min(js, key=lambda x: abs(ks[x] - k))]

    rest = sorted((c for c in pieces if id(c) not in seed_ids), key=lambda c: -c["n"])
    for c in rest:
        segs = (c["frames"] // seg_every).astype(int)
        best = None
        for i, ident in enumerate(ids):
            overlap = ident["occ"][segs].mean() if len(segs) else 1.0
            if overlap > 0.1:
                continue
            app = _bhatt(c["hist"], ident["hist"])
            o0, o1 = c["obs"][0], c["obs"][-1]
            ref = nearest_obs(ident, o0.k)
            pen = 0.0
            if ref is not None:
                a, b = (o0, ref) if abs(ref.k - o0.k) <= abs(ref.k - o1.k) else (o1, ref)
                dt = max(1e-3, abs(a.k - b.k) / proc_fps)
                dist = float(np.hypot(a.court[0] - b.court[0], a.court[1] - b.court[1]))
                if dist / dt > MAX_SPEED_FT_S and dt < 10:
                    pen = 0.6
                elif dt < 10:
                    pen = min(0.3, dist / 60.0)
                # Within a phase nobody changes end, so the wrong half is a strong no.
                if (a.court[1] < NET_Y) != (b.court[1] < NET_Y) and abs(a.court[1] - NET_Y) > 3 and abs(b.court[1] - NET_Y) > 3:
                    pen += 0.4
            cost = app + pen
            if best is None or cost < best[0]:
                best = (cost, i)
        if best is None or best[0] > 0.75:
            continue  # bystander / ball kid / unmatched
        ident = ids[best[1]]
        ident["pieces"].append(c)
        ident["occ"][segs] = True
        ident["obs"].extend(c["obs"])
        ident.pop("ks", None)
        if c["hist"] is not None:
            if ident["hist"] is None:
                ident["hist"] = c["hist"]
            else:
                w = ident["w"]
                ident["hist"] = (ident["hist"] * w + c["hist"] * c["n"]) / (w + c["n"])
        ident["w"] += c["n"]
    for ident in ids:
        ident["obs"].sort(key=lambda o: o.k)
        ident["near"] = float(np.mean([o.court[1] for o in ident["obs"]])) >= NET_Y
    return ids


def _teams_in_phase(ids):
    """Pair a phase's identities into two teams by which half they share."""
    def same_half(a, b):
        fa = {o.k: o.court[1] < NET_Y for o in a["obs"]}
        hits = tot = 0
        for o in b["obs"]:
            if o.k in fa:
                tot += 1
                hits += fa[o.k] == (o.court[1] < NET_Y)
        return hits / tot if tot else (1.0 if a["near"] == b["near"] else 0.0)

    n = len(ids)
    if n >= 4:
        best = None
        for pair in [((0, 1), (2, 3)), ((0, 2), (1, 3)), ((0, 3), (1, 2))]:
            sc = sum(same_half(ids[a], ids[b]) for a, b in pair)
            if best is None or sc > best[0]:
                best = (sc, pair)
        teams = [list(best[1][0]), list(best[1][1])]
    elif n == 3:
        best = max(itertools.combinations(range(3), 2), key=lambda p: same_half(ids[p[0]], ids[p[1]]))
        teams = [list(best), [i for i in range(3) if i not in best]]
    else:
        teams = [[i] for i in range(n)]
    for t in teams:
        for i in t:
            ids[i]["group"] = tuple(t)
    return teams


class _Template:
    """Running clothing-colour model of one person, kept per end of the court
    (a player looks different near the camera than at the far end)."""

    def __init__(self):
        self.h = {}  # side -> (sum_hist, weight)

    def add(self, hist, near, w):
        if hist is None:
            return
        s, ww = self.h.get(near, (np.zeros_like(hist, dtype=np.float64), 0.0))
        self.h[near] = (s + hist * w, ww + w)

    def get(self, near):
        if near in self.h:
            s, w = self.h[near]
            return s / max(w, 1e-9)
        tot = [v for v in self.h.values()]
        if not tot:
            return None
        s = sum(v[0] for v in tot)
        w = sum(v[1] for v in tot)
        return s / max(w, 1e-9)


def resolve(p1, player_names: dict | None = None):
    seg_every = p1.seg_every
    cands = _candidates(p1)
    if not cands:
        return {}, [], {}

    # How many players: typical simultaneous on-court count.
    cnt = _player_count(cands, p1.n_frames, seg_every)
    nz = cnt[cnt > 0]
    P = int(np.clip(np.percentile(nz, 90), 2, 4)) if len(nz) else 2

    by_tid = defaultdict(list)
    for o in p1.obs:
        by_tid[o.tid].append(o)
    all_tracks = [sorted(v, key=lambda o: o.k) for v in by_tid.values() if len(v) >= 6]
    phases, crossings = _phases(cands, P, p1.n_frames, seg_every, p1.proc_fps, all_tracks)

    # Stitch identities inside each phase.
    phase_ids = []
    for a, b in phases:
        pieces = []
        for c in cands:
            obs = [o for o in c["obs"] if a <= o.k < b]
            if len(obs) >= 5:
                pieces.append(_piece(c["tid"], obs, c["hist"]))
        ids = _stitch(pieces, P, p1.n_frames, seg_every, p1.proc_fps)
        _teams_in_phase(ids)
        phase_ids.append(ids)

    # Court-end-neutral appearance: a player at the far end is smaller, lit
    # differently and mixed with more court colour, so compare what is left after
    # taking out the average look of everyone at that end over the whole match.
    side_mean = {}
    for near in (True, False):
        hs = [(x["hist"], x["w"]) for ids in phase_ids for x in ids if x["near"] == near and x["hist"] is not None]
        if hs:
            side_mean[near] = sum(h * w for h, w in hs) / sum(w for _, w in hs)
    for ids in phase_ids:
        for x in ids:
            h = x["hist"]
            x["res"] = None if h is None or x["near"] not in side_mean else (h - side_mean[x["near"]])

    def res_dist(r, tmpl):
        if r is None or tmpl is None:
            return 0.5
        na, nb = np.linalg.norm(r), np.linalg.norm(tmpl)
        if na < 1e-9 or nb < 1e-9:
            return 0.5
        return float((1 - np.dot(r, tmpl) / (na * nb)) / 2)

    # Link phases in time order to the same people, keeping team-mates together.
    people = []      # {"team", "tmpl": _Template (raw, per end), "res": (sum, w), "obs", "tids", "near"}
    for pi, ids in enumerate(phase_ids):
        if not ids:
            continue
        if not people:
            groups = sorted({x["group"] for x in ids}, key=lambda g: -len(g))
            for x in ids:
                t = _Template()
                t.add(x["hist"], x["near"], x["w"])
                people.append({"team": groups.index(x["group"]) if len(groups) > 1 else 0, "tmpl": t,
                               "res": (x["res"] * x["w"], x["w"]) if x["res"] is not None else (None, 0.0),
                               "obs": list(x["obs"]), "tids": {c["tid"] for c in x["pieces"]}, "near": x["near"]})
            continue
        n_cross = crossings[pi - 1] if pi - 1 < len(crossings) else 0
        cands_by = {}
        colour_by = {}
        for perm in itertools.permutations(range(len(people)), min(len(ids), len(people))):
            ok = True
            cost = 0.0
            colour = 0.0  # clothing colour only, no continuity bonus
            raw = 0.0
            for i in range(len(perm)):
                for j in range(i + 1, len(perm)):
                    if (ids[i]["group"] == ids[j]["group"]) != (people[perm[i]]["team"] == people[perm[j]]["team"]):
                        ok = False
                        break
                if not ok:
                    break
            if not ok:
                continue
            switched = []
            for i, x in enumerate(ids[:len(perm)]):
                per = people[perm[i]]
                rs, rw = per["res"]
                tmpl_res = rs / rw if rs is not None and rw > 0 else None
                b = _bhatt(x["hist"], per["tmpl"].get(x["near"]))
                c = 0.35 * b + 0.65 * res_dist(x["res"], tmpl_res)
                cost += c
                colour += c
                raw += b
                if per["tids"] & {c["tid"] for c in x["pieces"]}:
                    cost -= 0.4
                # Short break: people are still roughly where they were.
                last, first = per["obs"][-1] if per["obs"] else None, x["obs"][0]
                if last is not None:
                    dt = abs(first.k - last.k) / p1.proc_fps
                    if dt < 10 and n_cross < 2:
                        dist = float(np.hypot(first.court[0] - last.court[0], first.court[1] - last.court[1]))
                        cost += min(0.4, dist / 40.0)
                switched.append(per["near"] != x["near"])
            is_switch = sum(switched) * 2 > len(switched)
            key = "sw" if is_switch else "stay"
            if key == "stay":
                # Same end as before: compare the plain colours; the end-neutral
                # ones are only needed when people have changed ends.
                cost += raw - colour
            colour_by[key] = min(colour_by.get(key, 9e9), colour)
            if key not in cands_by or cost < cands_by[key][0]:
                cands_by[key] = (cost, perm)
        # Keep everyone at the same end unless there is clear evidence of an end
        # change: people seen walking round the net, or colours that clearly fit
        # the swap better. A wrong swap mislabels every stat after it.
        stay, sw = cands_by.get("stay"), cands_by.get("sw")
        if stay and sw:
            margin = 0.0 if n_cross >= 2 else 0.12 * len(ids)
            # Decide on colour alone: a track that runs a few seconds past the cut
            # (players finishing the point before they walk round) is not evidence
            # that nobody changed ends.
            best = sw if colour_by["sw"] < colour_by["stay"] - margin else stay
        else:
            best = stay or sw
        if best is None:
            continue
        for i, x in enumerate(ids[:len(best[1])]):
            per = people[best[1][i]]
            per["tmpl"].add(x["hist"], x["near"], x["w"])
            if x["res"] is not None:
                rs, rw = per["res"]
                per["res"] = ((rs if rs is not None else 0) + x["res"] * x["w"], rw + x["w"])
            per["obs"].extend(x["obs"])
            per["tids"] |= {c["tid"] for c in x["pieces"]}
            per["near"] = x["near"]
    for per in people:
        per["obs"].sort(key=lambda o: o.k)

    def start_pos(per):
        obs = per["obs"][: max(5, len(per["obs"]) // 20)]
        return np.mean([o.court for o in obs], 0)

    # Team A = the team that starts on the near side (closest to the camera).
    team_ids = sorted({p["team"] for p in people})
    teams = [[per for per in people if per["team"] == t] for t in team_ids]
    teams.sort(key=lambda t: -np.mean([start_pos(per)[1] for per in t]))
    names = player_names or {}
    players = []
    tid_to_pid = {}
    ident = {}
    for ti, team in enumerate(teams[:2]):
        letter = "AB"[ti]
        for j, per in enumerate(sorted(team, key=lambda per: start_pos(per)[0])):
            pid = f"{letter}{j + 1}"
            sx, sy = start_pos(per)
            slot = f"{'near' if sy >= NET_Y else 'far'}-{'left' if sx < 10 else 'right'}"
            players.append({"id": pid, "team": letter, "slot": slot, "name": names.get(slot) or pid})
            for t in per["tids"]:
                tid_to_pid.setdefault(t, pid)
            ident[pid] = {"obs": per["obs"], "tids": sorted(per["tids"])}
    return tid_to_pid, players, ident
