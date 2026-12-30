"""Run the whole Match Vision pipeline for one video.

CLI (local test):  python -m mv.run VIDEO_OR_URL --corners "[[x,y],...]" --out DIR
"""
from __future__ import annotations

import argparse
import json
import logging
import os
import time

import numpy as np

from . import __version__, partners, shotfilter
from .analyze import run_pass1
from .court import Court
from .events import ball_activity, classify_shots, clean_ball, detect_events, held_frames, pick_ball, rallies_from_hits, rallies_from_play
from .identity import resolve
from .render import render
from .play import find_play
from .scoring import enabled as scoring_on, estimate_score
from .stats import build_timeline, movement, player_tracks, thumb
from .video import download, geometry, probe, to_sdr, to_square_pixels

log = logging.getLogger("mv.run")

STAGES = [("download", 0.08), ("analyse", 0.57), ("events", 0.05), ("render", 0.30)]


class Progress:
    def __init__(self, cb=None):
        self.cb = cb
        self.stage = None
        self.base = 0.0
        self.weight = 0.0

    def start(self, name):
        acc = 0.0
        for n, w in STAGES:
            if n == name:
                self.stage, self.base, self.weight = name, acc, w
                break
            acc += w
        self(0.0)

    def __call__(self, frac):
        if self.cb:
            self.cb(self.stage, round(self.base + self.weight * max(0.0, min(1.0, frac)), 4))


def _ball_rallies(hits, p1, team_of, activity, ball):
    """The hits and rallies the score is worked out from: the ball-only rules it was tested with."""
    hits = [dict(h) for h in hits]
    rallies = rallies_from_hits(hits, p1.proc_fps, p1.n_frames, team_of, activity, ball=ball,
                                tidy=p1.ball_name.startswith("tracknet"))
    return [h for h in hits if "rally" in h], rallies


def _score(path, info, p1, tracks, players, hits, events, held, ball, rallies, corners):
    # An extra: whatever goes wrong here, the user still gets the video and the other stats.
    try:
        step = max(1, round(info["fps"] / p1.proc_fps))
        return estimate_score(path, step, tracks, players, hits, events, held, ball, rallies,
                              p1.proc_fps, p1.n_frames, corners)
    except Exception:
        log.exception("could not estimate the score")
        return {"version": 1, "estimated": True, "shown": False, "reason": "error", "confidence": None,
                "cameraAngle": None, "final": None, "points": []}


def run(video, corners, out_dir, player_names=None, progress_cb=None, segmenter=None, ball_det=None):
    t0 = time.time()
    os.makedirs(out_dir, exist_ok=True)
    pr = Progress(progress_cb)
    pr.start("download")
    path = download(video, pr)
    from .render import encoder
    shape = geometry(path)
    log.info("video shape: %s", shape)
    path, was_hdr = to_sdr(path, encoder())
    path = to_square_pixels(path, encoder())
    info = probe(path)
    if not info["frames"]:
        raise RuntimeError("Could not read the video.")
    if not corners or len(corners) != 4:
        raise ValueError("Match Vision needs the 4 court corners.")

    pr.start("analyse")
    p1 = run_pass1(path, info, corners, pr, segmenter=segmenter, ball_det=ball_det)

    pr.start("events")
    tid_to_pid, players, ident = resolve(p1, player_names, Court(corners))
    if not players:
        raise RuntimeError("No players found on the court. Check the court corners.")
    tracks = player_tracks(ident, p1.n_frames, p1.seg_every)
    court = Court(corners)

    def players_at(k):
        k0 = k - k % p1.seg_every
        for pid, tr in tracks.items():
            o = tr.get(k0) or tr.get(k0 + p1.seg_every) or tr.get(k0 - p1.seg_every)
            if o is not None:
                yield pid, o

    def players_near(k):
        # A player hidden or blurred for a moment: use where they were just before or after.
        k0 = k - k % p1.seg_every
        reach = max(p1.seg_every, int(p1.proc_fps * 0.5))
        for pid, tr in tracks.items():
            for dk in range(0, reach + 1, p1.seg_every):
                o = tr.get(k0 - dk) or tr.get(k0 + dk)
                if o is not None:
                    yield pid, o
                    break

    if p1.ball_name != "none" and not p1.ball_name.startswith("tracknet"):
        # The held-ball, play and rally steps below only run for a "tracknet" name; a renamed
        # tracker would silently skip them and lose every score. Stop instead.
        raise RuntimeError(f"ball model name {p1.ball_name!r} does not start with 'tracknet': ball steps would be skipped")
    ball = clean_ball(pick_ball(p1.ball, players_at), info["width"])
    audio_times = None
    if info.get("has_audio"):
        from .audio import onsets  # noqa: WPS433

        audio_times, _ = onsets(path)
    events = (detect_events(ball, p1.proc_fps, info["width"], players_near, court, audio_times)
              if p1.ball_name != "none" else [])
    all_events, in_play, held = events, ball, None
    if p1.ball_name.startswith("tracknet"):
        # This tracker also follows a ball that is carried or passed between points: not in play.
        # (With the older detector the same rule loses real shots.)
        held = held_frames(ball, p1.proc_fps, players_at)
        events = [e for e in events if e["kind"] != "hit" or not held[e["k"]]]
        in_play = ball.copy()
        in_play[held] = np.nan
    hits = [e for e in events if e["kind"] == "hit"]
    bounces = [e for e in events if e["kind"] == "bounce"]
    activity = ball_activity(in_play, p1.proc_fps, info["width"]) if p1.ball_name != "none" else None
    team_of = {p["id"]: p["team"] for p in players}
    play, unknown = None, []
    if p1.ball_name.startswith("tracknet"):
        play, unknown = find_play(tracks, ball, activity, hits, court, p1.proc_fps, p1.n_frames)
    score_from = None
    if scoring_on():  # before the rally step below, which marks and drops hits
        score_from = _ball_rallies(hits, p1, team_of, activity, ball)
    if play:
        rallies = rallies_from_play(play, hits, p1.proc_fps, team_of, ball)
    else:  # not four players: the ball alone
        rallies = rallies_from_hits(hits, p1.proc_fps, p1.n_frames, team_of, activity, ball=ball,
                                    tidy=p1.ball_name.startswith("tracknet"))
    hits = [h for h in hits if "rally" in h]  # lone hits outside rallies are mostly noise
    classify_shots(hits, ball, p1.proc_fps, court, info["height"],
                   in_play if p1.ball_name.startswith("tracknet") else None)
    filtered = None
    if shotfilter.enabled() and shotfilter.camera_ok(corners, info["width"], info["height"]):
        # from here on every shot count comes from the filtered list
        hits, filtered = shotfilter.apply(path, info, p1.proc_fps, hits, rallies, ball)
    # Last, so rallies, shots and score stay as they are: put partners' swapped names back.
    before, changes = tracks, {}
    try:
        changes = partners.name_changes(tracks, partners.sample_step(p1.proc_fps, p1.seg_every))
        if changes:
            tracks, hits = partners.rename(changes, tracks, hits)
    except Exception:
        log.exception("partner names: left as they were")
        tracks, changes = before, {}
    moves = {pid: movement(tr, p1.proc_fps) for pid, tr in tracks.items()}
    thumbs = {}
    for p in players:
        best = None
        for t in {o.tid for o in tracks[p["id"]].values()} if changes else ident[p["id"]]["tids"]:
            ti = p1.tracks.get(t)
            if ti is None or ti.best_crop is None:
                continue
            if changes and getattr(tracks[p["id"]].get(ti.best_k), "tid", None) != t:
                continue  # this track's best picture shows the partner
            if best is None or ti.best_score > best.best_score:
                best = ti
        thumbs[p["id"]] = thumb(best.best_crop) if best else None
    meta = {
        "worker": __version__,
        "segModel": p1.seg_name,
        "ballModel": p1.ball_name,
        "procFps": round(p1.proc_fps, 3),
        "audioOnsets": int(len(audio_times)) if audio_times is not None else None,
        "avOffset": events[0].get("avOffset") if events else None,
        "shape": shape,  # stored picture, pixel aspect and rotation -> the picture users see
        "hdr": was_hdr,  # HDR source tone-mapped to SDR before analysis
        # share of frames with a tracked ball; the app hides rally/shot panels when it's too low
        "ballCoverage": round(float((~np.isnan(ball).any(1)).mean()), 3) if len(ball) else 0.0,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    if filtered:
        meta["shotFilter"] = filtered
    if changes:  # seconds of the match where two partners' names were the wrong way round
        meta["namesPutRight"] = {"+".join(p): round(float(sw.sum()) * .4, 1) for p, (_, sw) in changes.items()}
    timeline = build_timeline(info, p1, players, moves, hits, bounces, rallies, thumbs, meta)
    # moments that are neither clearly play nor clearly rest: the app must not say "between points"
    timeline["unknown"] = [{"start": round(a, 2), "end": round(b, 2)} for a, b in unknown]
    if scoring_on():
        timeline["score"] = _score(path, info, p1, before, players, score_from[0], all_events, held, ball,
                                   score_from[1], corners)
    pr(1.0)

    pr.start("render")
    overlay = os.path.join(out_dir, "overlay.mp4")
    render(path, info, p1, players, tracks, ball, corners, overlay, pr)
    timeline["meta"]["seconds"] = round(time.time() - t0, 1)
    with open(os.path.join(out_dir, "timeline.json"), "w") as f:
        json.dump(timeline, f, separators=(",", ":"))
    return {"overlay": overlay, "timeline": os.path.join(out_dir, "timeline.json"), "seconds": time.time() - t0}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("--corners", required=True)
    ap.add_argument("--out", default="out")
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO)
    last = [None, -1]

    def cb(stage, p):
        if stage != last[0] or p - last[1] >= 0.05:
            print(f"{stage:9s} {p * 100:5.1f}%", flush=True)
            last[:] = [stage, p]

    res = run(args.video, json.loads(args.corners), args.out, progress_cb=cb)
    print(json.dumps(res, default=str))


if __name__ == "__main__":
    main()
