"""Turn tracker ids into stable players (A1, A2, B1, B2) for the whole match.

ByteTrack ids break whenever players cross or leave the frame. We stitch the
fragments into identities using clothing colour (appearance histogram), time
(one identity can't be in two places at once) and plausible movement speed,
then pair identities into teams by which half of the court they share.
Bystanders (mostly off court, or matching nobody) are dropped.
"""
from __future__ import annotations

import itertools
from collections import defaultdict

import cv2
import numpy as np

from .court import NET_Y, on_court

MAX_SPEED_FT_S = 26.0  # ~8 m/s, faster than any player moves


def _bhatt(a, b):
    if a is None or b is None:
        return 0.5
    return float(cv2.compareHist(a.astype(np.float32), b.astype(np.float32), cv2.HISTCMP_BHATTACHARYYA))


def resolve(p1, player_names: dict | None = None):
    seg_every = p1.seg_every
    by_tid = defaultdict(list)
    for o in p1.obs:
        by_tid[o.tid].append(o)

    cands = []
    for tid, ti in p1.tracks.items():
        if ti.n >= 6 and ti.n_on >= max(5, 0.5 * ti.n):
            on = [o for o in by_tid[tid] if on_court(*o.court)]
            frames = np.array([o.k for o in on])
            hist = np.mean(ti.hists, 0) if ti.hists else None
            cands.append({"tid": tid, "frames": frames, "obs": on, "hist": hist, "n": len(on)})
    if not cands:
        return {}, [], {}

    # How many players: typical simultaneous on-court count.
    count = defaultdict(int)
    for c in cands:
        for k in c["frames"]:
            count[int(k)] += 1
    counts = np.array(list(count.values()))
    P = int(np.clip(np.percentile(counts, 90), 2, 4))

    # Seed identities from the frame where P long tracks are all present.
    length = {c["tid"]: c["n"] for c in cands}
    present = defaultdict(list)
    for c in cands:
        for k in c["frames"]:
            present[int(k)].append(c["tid"])
    best_k, best_score = None, -1
    for k, tids in present.items():
        if len(tids) >= P:
            s = sum(sorted((length[t] for t in tids), reverse=True)[:P])
            if s > best_score:
                best_k, best_score = k, s
    if best_k is None:
        best_k = max(present, key=lambda k: len(present[k]))
    seeds = sorted(present[best_k], key=lambda t: -length[t])[:P]

    nseg = p1.n_frames // seg_every + 2
    ids = []
    cand_by_tid = {c["tid"]: c for c in cands}
    for t in seeds:
        c = cand_by_tid[t]
        occ = np.zeros(nseg, bool)
        occ[(c["frames"] // seg_every).astype(int)] = True
        ids.append({"tids": [t], "occ": occ, "hist": c["hist"], "w": c["n"], "obs": list(c["obs"])})

    def nearest_obs(ident, k):
        # observation in this identity closest in time to frame k
        if "ks" not in ident:
            ident["obs"].sort(key=lambda o: o.k)
            ident["ks"] = np.array([o.k for o in ident["obs"]])
        ks = ident["ks"]
        if len(ks) == 0:
            return None
        j = int(np.searchsorted(ks, k))
        js = [x for x in (j - 1, j) if 0 <= x < len(ks)]
        return ident["obs"][min(js, key=lambda x: abs(ks[x] - k))]

    rest = sorted((c for c in cands if c["tid"] not in seeds), key=lambda c: -c["n"])
    for c in rest:
        segs = (c["frames"] // seg_every).astype(int)
        best = None
        for i, ident in enumerate(ids):
            overlap = ident["occ"][segs].mean() if len(segs) else 1.0
            if overlap > 0.1:
                continue
            app = _bhatt(c["hist"], ident["hist"])
            # movement plausibility from the closest-in-time observation
            o0, o1 = c["obs"][0], c["obs"][-1]
            ref = nearest_obs(ident, o0.k)
            pen = 0.0
            if ref is not None:
                a, b = (o0, ref) if abs(ref.k - o0.k) <= abs(ref.k - o1.k) else (o1, ref)
                dt = max(1e-3, abs(a.k - b.k) / p1.proc_fps)
                dist = float(np.hypot(a.court[0] - b.court[0], a.court[1] - b.court[1]))
                if dist / dt > MAX_SPEED_FT_S and dt < 10:
                    pen = 0.6
                elif dt < 10:
                    pen = min(0.3, dist / 60.0)
            cost = app + pen
            if best is None or cost < best[0]:
                best = (cost, i)
        if best is None or best[0] > 0.75:
            continue  # bystander / ball kid / unmatched
        ident = ids[best[1]]
        ident["tids"].append(c["tid"])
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

    # Teams: identities sharing a half of the court most of the time.
    def same_half(a, b):
        fa = {o.k: o.court[1] < NET_Y for o in a["obs"]}
        hits = tot = 0
        for o in b["obs"]:
            if o.k in fa:
                tot += 1
                hits += fa[o.k] == (o.court[1] < NET_Y)
        return hits / tot if tot else 0.5

    n = len(ids)
    if n >= 4:
        best = None
        for pair in [((0, 1), (2, 3)), ((0, 2), (1, 3)), ((0, 3), (1, 2))]:
            s = sum(same_half(ids[a], ids[b]) for a, b in pair)
            if best is None or s > best[0]:
                best = (s, pair)
        teams = [list(best[1][0]), list(best[1][1])]
    elif n == 3:
        best = max(itertools.combinations(range(3), 2), key=lambda p: same_half(ids[p[0]], ids[p[1]]))
        teams = [list(best), [i for i in range(3) if i not in best]]
    else:
        teams = [[i] for i in range(n)]

    def start_pos(i):
        obs = ids[i]["obs"][: max(5, len(ids[i]["obs"]) // 20)]
        return np.mean([o.court for o in obs], 0)

    # Team A = the team that starts on the near side (closest to the camera).
    teams.sort(key=lambda t: -np.mean([start_pos(i)[1] for i in t]))
    names = player_names or {}
    players = []
    tid_to_pid = {}
    for ti, team in enumerate(teams[:2]):
        letter = "AB"[ti]
        for j, i in enumerate(sorted(team, key=lambda i: start_pos(i)[0])):
            pid = f"{letter}{j + 1}"
            sx, sy = start_pos(i)
            slot = f"{'near' if sy >= NET_Y else 'far'}-{'left' if sx < 10 else 'right'}"
            players.append({"id": pid, "team": letter, "slot": slot, "name": names.get(slot) or pid,
                            "_ident": i})
            for t in ids[i]["tids"]:
                tid_to_pid[t] = pid
    return tid_to_pid, players, {p["id"]: ids[p["_ident"]] for p in players}
