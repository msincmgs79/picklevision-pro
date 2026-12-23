"""Run the analysis endpoints' own code on local video files and save the results.

For comparing two builds of the API on the same matches without touching the live
one: start each image as a throwaway container and run this inside it.

    docker run --rm --gpus all -e INFER_DEVICE=0 -e USE_LOCAL_MODEL=1 -v <videos>:/v:ro -v <out>:/out \
        -v <this folder>:/g:ro <image> python /g/local_run.py /v/list.json /out/<label>

list.json: [{"name": "...", "file": "/v/x.mp4", "corners": [[x,y] x4]}]. No download, no
Gemini call, no upload. Player cards are saved without the AI text and ratings.
"""
import json
import os
import pathlib
import sys
import tempfile
import time

sys.path.insert(0, os.getcwd())
import main as M  # noqa: E402


def local(path):
    out = tempfile.mktemp(".mp4")   # the endpoint deletes its copy
    os.symlink(path, out)
    return out


M.download_video = local
M.gemini_breakdown = lambda *a, **k: {"players": []}
only = sys.argv[3].split(",") if len(sys.argv) > 3 else None
for v in json.load(open(sys.argv[1])):
    p, c = v["file"], v["corners"]
    out = pathlib.Path(sys.argv[2]) / v["name"]
    out.mkdir(parents=True, exist_ok=True)
    times = {}
    for name, fn in {
        "infer": lambda: M.infer(M.InferenceRequest(videoUrl=p, corners=c)).model_dump(),
        "track_full": lambda: M.track(M.TrackRequest(videoUrl=p, corners=c, fullVideo=True)),
        "track_window": lambda: M.track(M.TrackRequest(videoUrl=p, corners=c, startSec=30, windowSec=20)),
        "players": lambda: M.players(M.PlayersRequest(videoUrl=p, corners=c)),
        "player_breakdown": lambda: M._run_player_breakdown(p, c, None),
    }.items():
        if only and name not in only:
            continue
        t = time.time()
        r = fn()
        times[name] = round(time.time() - t, 1)
        (out / f"{name}.json").write_text(json.dumps(r))
        print(v["name"], name, times[name], "s", {k: x for k, x in r.items() if not isinstance(x, (list, dict))}, flush=True)
    (out / "_timings.json").write_text(json.dumps(times))
