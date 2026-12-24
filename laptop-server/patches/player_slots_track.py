"""Build-time patch: one person per player slot per frame in /player-breakdown.

Problem (in the backend code itself, Railway had it too): player_slots() puts
EVERY person detected in a quarter of the court into that player's slot. When
someone else stands in that quarter (a coach or spectator by the net post, a
player from the next court) the slot holds two people per frame, and the
"movement" sum zig-zags between them every sample. Result: one card with ~10x
the movement, a fake "at net" %, and coverage cells on the sideline.

Fix: inside each slot keep at most one detection per frame, the one that
continues the player's path (nearest to the last kept point, within a running
speed limit), preferring people on the court. Card fields and the app are
unchanged; only the numbers that go into them are cleaner.

Applied by Dockerfile.gpu to the backend's main.py. Exits non-zero if the code
it patches has changed, so the build fails instead of silently skipping it.
"""
import ast
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "main.py"
src = open(path, encoding="utf-8").read()

ANCHOR_DEF = "def player_slots(samples):"
ANCHOR_SORT = '        ss = sorted(ss, key=lambda x: x["t"])\n'

HELPER = '''SLOT_MAX_SPEED = float(os.getenv("SLOT_MAX_SPEED", "25"))       # ft/s, faster than any rally sprint
SLOT_ON_COURT_FT = float(os.getenv("SLOT_ON_COURT_FT", "3"))     # within this of the lines = on court (serving)
SLOT_WALK_SPEED = float(os.getenv("SLOT_WALK_SPEED", "4"))      # ft/s, for stepping off the court
SLOT_STEP_OUT_FT = 3.0
SLOT_MAX_OFF_RUN = 3                                             # off-court picks in a row, then stop following
SLOT_REACQUIRE_S = float(os.getenv("SLOT_REACQUIRE_S", "3"))     # lost this long -> pick again, on-court only
SLOT_GIVEUP_S = float(os.getenv("SLOT_GIVEUP_S", "10"))          # lost this long -> accept anyone in the slot


def _track_slot(ss):
    """Keep one detection per frame for a slot: the one that continues the
    player's path. Other people in the same quarter (coach, spectator, next
    court) are dropped instead of being averaged into this player's stats."""
    by_t = {}
    for s in ss:
        by_t.setdefault(s["t"], []).append(s)
    dist = lambda a, b: ((a["cx"] - b["cx"]) ** 2 + (a["cy"] - b["cy"]) ** 2) ** 0.5
    on_court = lambda c: _court_dist_outside(c["cx"], c["cy"]) <= SLOT_ON_COURT_FT
    out, last, off_run = [], None, 0
    for t in sorted(by_t):
        cands = by_t[t]
        inside = [c for c in cands if on_court(c)]
        if last is None:
            pool = inside or cands
            pick = max(pool, key=lambda c: c["boxh"])
        else:
            gap = t - last["t"]
            limit = SLOT_MAX_SPEED * gap + 2.0
            near_in = [c for c in inside if dist(c, last) <= limit]
            # someone just off the court only counts as this player if they are a
            # walking step from the last point (stepping out to serve or chase);
            # otherwise a coach standing by the net post would get picked whenever
            # the player is missed for a frame
            step_out = [c for c in cands if not on_court(c)
                        and dist(c, last) <= SLOT_STEP_OUT_FT + SLOT_WALK_SPEED * gap]
            if off_run >= SLOT_MAX_OFF_RUN:  # a "player" parked off the court is not a player
                step_out = []
            if near_in or step_out:
                pick = min(near_in or step_out, key=lambda c: dist(c, last))
            elif gap > SLOT_GIVEUP_S:
                pick = min(inside or cands, key=lambda c: dist(c, last))
            elif gap > SLOT_REACQUIRE_S and inside:
                pick = min(inside, key=lambda c: dist(c, last))
            else:
                continue
        off_run = 0 if on_court(pick) else off_run + 1
        out.append(pick)
        last = pick
    return out


'''

if src.count(ANCHOR_DEF) != 1 or src.count(ANCHOR_SORT) != 1 or "def _court_dist_outside" not in src:
    sys.exit("player_slots_track: backend code changed, patch not applied")
if "def _track_slot" in src:
    sys.exit("player_slots_track: already applied")

src = src.replace(ANCHOR_DEF, HELPER + ANCHOR_DEF)
src = src.replace(ANCHOR_SORT, '        ss = _track_slot(ss)\n')
ast.parse(src)
open(path, "w", encoding="utf-8").write(src)
print("player_slots_track: applied")
