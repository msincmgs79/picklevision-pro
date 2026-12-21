"""Build-time patch: "at net" counts players AT the kitchen line, not only in it.

The backend counted a position as "at net" only when it was inside the
7 ft non-volley zone. Good players stand just BEHIND the kitchen line (you
can't volley from inside it), so a player holding the line all match showed
0% at net (Martin, 21 Dec 2026). Count positions inside the kitchen or within
AT_NET_LINE_BAND_FT (default 3 ft) behind its line, which also absorbs the
foot-point error of the person detector. Applies to the player cards and the
court-coverage summary. Fields and app are unchanged.

Fails if the at-net lines change, so the build can't silently skip it.
"""
import ast
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "main.py"
src = open(path, encoding="utf-8").read()

DEF = "NVZ_FT = 7.0"
OLD = '- 22) <= NVZ_FT'
if src.count(DEF) != 1 or src.count(OLD) != 3:
    sys.exit(f"at_kitchen_line: expected 3 at-net checks, found {src.count(OLD)}; patch not applied")
line_end = src.index(DEF)
line_end = src.index("\n", line_end) + 1
src = (src[:line_end]
       + 'AT_NET_LINE_BAND_FT = float(os.getenv("AT_NET_LINE_BAND_FT", "3"))  # ft behind the kitchen line still "at the line"\n'
       + 'AT_NET_FT = NVZ_FT + AT_NET_LINE_BAND_FT\n'
       + src[line_end:])
src = src.replace(OLD, '- 22) <= AT_NET_FT')
ast.parse(src)
open(path, "w", encoding="utf-8").write(src)
print("at_kitchen_line: applied")
