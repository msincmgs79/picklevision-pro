"""Build-time patch: keep the server answering while a long analysis runs.

/infer, /track, /players, /analyze-shots and /reel are declared `async def` but
contain no `await`: the download, frame extraction, detection and Gemini call
all block. FastAPI runs an async handler on the single event loop, so while
one of these runs the server answers nothing else: /health times out (Docker
marks the container unhealthy), the app's progress polls hang, and a second
user's request waits for the first. Seen on 21 Dec 2026 with a 2.56 GB video
on /analyze-shots.

Declaring them plain `def` makes FastAPI run each one in its worker thread
pool, which is exactly how /player-breakdown already works. Same code, same
results; the server just stays responsive. Fails if the handlers change or
start using `await`, so the build can't silently mis-apply it.
"""
import ast
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "main.py"
src = open(path, encoding="utf-8").read()

HANDLERS = ["infer", "track", "players", "analyze_shots", "reel"]

if "await " in src:
    sys.exit("sync_handlers: backend now uses await, patch not applied")
for name in HANDLERS:
    old = f"\nasync def {name}(request"
    if src.count(old) != 1:
        sys.exit(f"sync_handlers: handler {name} changed, patch not applied")
    src = src.replace(old, f"\ndef {name}(request")
ast.parse(src)
open(path, "w", encoding="utf-8").write(src)
print("sync_handlers: applied")
