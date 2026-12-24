"""Capture analysis results from one backend so another can be compared to it.

    python capture.py --base https://picklevision-pro-production.up.railway.app --label railway
    python capture.py --base http://127.0.0.1:8000 --label laptop

Reads golden/videos.json (copy videos.example.json). Writes golden/out/<label>/<name>/<endpoint>.json
plus timings. Use signed video URLs that stay valid for the whole run (e.g. 24 h).
Skips /analyze-shots and the Gemini text in /player-breakdown by default (LLM wording
varies run to run and costs money); pass --with-gemini to include them.
"""
import argparse, json, pathlib, sys, time
import requests

HERE = pathlib.Path(__file__).parent


def post(base, path, body, timeout=1800):
    t = time.time()
    r = requests.post(f"{base}{path}", json=body, timeout=timeout)
    return r.status_code, (r.json() if r.headers.get("content-type", "").startswith("application/json") else {"_bytes": len(r.content)}), round(time.time() - t, 1)


def breakdown(base, body):
    t = time.time()
    r = requests.post(f"{base}/player-breakdown", json=body, timeout=120)
    d = r.json()
    if not d.get("jobId"):
        return r.status_code, d, round(time.time() - t, 1)
    while True:
        time.sleep(5)
        s = requests.get(f"{base}/player-breakdown-status", params={"jobId": d["jobId"]}, timeout=60).json()
        if s.get("status") in ("done", "error", "failed"):
            return 200 if s.get("status") == "done" else 500, s, round(time.time() - t, 1)
        if time.time() - t > 3600:
            return 504, {"error": "timeout"}, round(time.time() - t, 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--label", required=True)
    ap.add_argument("--videos", default=str(HERE / "videos.json"))
    ap.add_argument("--with-gemini", action="store_true")
    a = ap.parse_args()
    base = a.base.rstrip("/")
    print("health:", requests.get(f"{base}/health", timeout=120).json())
    for v in json.load(open(a.videos)):
        out = HERE / "out" / a.label / v["name"]
        out.mkdir(parents=True, exist_ok=True)
        common = {"videoUrl": v["videoUrl"], "corners": v.get("corners")}
        jobs = [
            ("infer", lambda: post(base, "/infer", common)),
            ("track_full", lambda: post(base, "/track", {**common, "startSec": 0, "windowSec": 20, "fullVideo": True})),
            ("track_window", lambda: post(base, "/track", {**common, "startSec": 30, "windowSec": 20, "fullVideo": False})),
            ("players", lambda: post(base, "/players", common)),
        ]
        if a.with_gemini:
            jobs += [("analyze_shots", lambda: post(base, "/analyze-shots", {"videoUrl": v["videoUrl"]})),
                     ("player_breakdown", lambda: breakdown(base, {**common, "playerNames": None}))]
        timings = {}
        for name, fn in jobs:
            try:
                code, data, secs = fn()
            except Exception as e:  # keep going; record the failure
                code, data, secs = 0, {"error": str(e)}, None
            timings[name] = {"status": code, "seconds": secs}
            (out / f"{name}.json").write_text(json.dumps(data, indent=1))
            print(f"{v['name']:<28} {name:<16} {code} {secs}s")
        (out / "_timings.json").write_text(json.dumps(timings, indent=1))


if __name__ == "__main__":
    sys.exit(main())
