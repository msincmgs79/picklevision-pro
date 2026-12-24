"""Build-time patch: run the plan check (plan_check.py) before every analysis.

Added as an app-wide dependency rather than per handler, so a new POST endpoint
can't be left open by accident. Does nothing unless REQUIRE_PLAN=1. Fails if the
app is created differently or an analysis endpoint changed, so the build can't
silently ship without the check.
"""
import ast
import re
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "main.py"
src = open(path, encoding="utf-8").read()

old = 'app = FastAPI(title="PickleVision Ball Detection", version="1.7.0")\n'
if src.count(old) != 1:
    sys.exit("plan_check: app creation changed, patch not applied")
src = src.replace(old, '''app = FastAPI(title="PickleVision Ball Detection", version="1.7.0",
              dependencies=[Depends(require_plan)])
''')

imp = "from fastapi import FastAPI, HTTPException\n"
if src.count(imp) != 1:
    sys.exit("plan_check: imports changed, patch not applied")
src = src.replace(imp, "from fastapi import Depends, FastAPI, HTTPException\n\nfrom plan_check import require_plan\n")

# The check reads videoUrl from POST bodies: every route must be one of these.
POSTS = {"/infer", "/track", "/players", "/player-breakdown", "/analyze-shots", "/reel"}
GETS = {"/health", "/player-breakdown-status"}
routes = set(re.findall(r'^@app\.(\w+)\("([^"]+)"', src, re.M))
if routes != {("post", p) for p in POSTS} | {("get", p) for p in GETS}:
    sys.exit(f"plan_check: endpoints changed, patch not applied: {sorted(routes)}")

ast.parse(src)
open(path, "w", encoding="utf-8").write(src)
print("plan_check: applied")
