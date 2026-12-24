"""Build-time patch: anchor the per-player AI ratings to the real level.

The /player-breakdown prompt tells Gemini to "USE THE FULL RANGE" of the
2.0-8.0 scale. With nothing pinning where on the scale a club game sits, a
social doubles match can come back at 3.8-5.9. This keeps the instruction to
separate the players (an earlier attempt that dropped it flattened everyone),
and adds where club players actually sit, so the spread is kept but the whole
group is not pushed up. JSON shape and app are unchanged.

Fails if the prompt text has changed, so the build can't silently skip it.
"""
import ast
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "main.py"
src = open(path, encoding="utf-8").read()

OLD = ('    "elite) — USE THE FULL RANGE so the strongest and weakest players are clearly "\n'
       '    "different numbers; do NOT claim to be an official DUPR. kitchenControl is 0-100. "\n')
NEW = ('    "elite). First judge the ABSOLUTE level you actually see: most club and social "\n'
       '    "players are 3.0-4.5; give 5.0+ only for clearly advanced, tournament-level play "\n'
       '    "and 6.0+ only for near-pro. Within that level, separate the players so the "\n'
       '    "strongest and weakest are clearly different numbers; do NOT claim to be an "\n'
       '    "official DUPR. kitchenControl is 0-100. "\n')

if src.count(OLD) != 1:
    sys.exit("rating_anchor: prompt text changed, patch not applied")
src = src.replace(OLD, NEW)
ast.parse(src)
open(path, "w", encoding="utf-8").write(src)
print("rating_anchor: applied")
