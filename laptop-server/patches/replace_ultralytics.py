"""Build-time patch: take Ultralytics (AGPL-3.0) out of the analysis API.

main.py found the ball with a YOLO11s fine-tune and the players with a stock
yolo11n, both through the ultralytics package. Ultralytics asks anyone selling a
closed product to buy its Enterprise licence, so both are replaced with
detectors.py: our own ball tracker and RF-DETR. Same frames are looked at, and
every endpoint returns the same fields, so the app is unchanged.

Fails if the code it targets has changed or if any mention of YOLO is left, so
the build can't silently ship the old models.
"""
import ast
import re
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "main.py"
src = open(path, encoding="utf-8").read()


def swap(old, new, what):
    global src
    if src.count(old) != 1:
        sys.exit(f"replace_ultralytics: {what} changed ({src.count(old)} matches), patch not applied")
    src = src.replace(old, new)


# 1. the two model wrappers -> detectors.py
start = "# --- Self-hosted fine-tuned model (v1 yolo11s)."
end = "def video_duration(path):"
if src.count(start) != 1 or src.count(end) != 1:
    sys.exit("replace_ultralytics: model section changed, patch not applied")
a, b = src.index(start), src.index(end)
src = src[:a] + '''# --- Own models, run in this process (detectors.py): PickleVision's ball tracker and
# RF-DETR for players. Loaded on first use. USE_LOCAL_*=0 falls back to Roboflow. ---
USE_LOCAL_MODEL = os.getenv("USE_LOCAL_MODEL", "0") == "1"
USE_LOCAL_PERSON = os.getenv("USE_LOCAL_PERSON", "1") == "1"


def detect_balls_local(video_path, max_frames=MAX_FRAMES):
    """Ball detection for /infer: one best ball per sampled frame, on the same
    frames sample_frames() would pick. Same dict shape as detect_balls()."""
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise ValueError("Cannot open video file")
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    cap.release()
    if total <= 0:
        raise ValueError("Unknown video length")
    found, w, h = find_ball(video_path, max(1, total // max_frames), max_frames)
    if not found:
        raise ValueError("No frames could be extracted from the video")
    raw = [{"frame": i, "x": b[0], "y": b[1], "confidence": b[2], "w": w, "h": h}
           for i, _t, b in found if b]
    return raw, total, fps, total / fps


def _track_points(found, w, h):
    return [{"t": t, "x": b[0], "y": b[1], "conf": b[2], "w": w, "h": h} for _i, t, b in found if b]


def _frame_step(video_path, target_fps):
    cap = cv2.VideoCapture(video_path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    cap.release()
    return max(1, int(round(fps / max(0.1, target_fps))))


def track_window_local(video_path, start_sec, window_sec,
                       target_fps=ROBOFLOW_TARGET_FPS, max_frames=ROBOFLOW_MAX_FRAMES, corners=None):
    """Windowed tracking with our own ball tracker."""
    found, w, h = find_ball(video_path, _frame_step(video_path, target_fps), max_frames,
                            start_sec=max(0.0, start_sec), end_sec=start_sec + window_sec, corners=corners,
                            max_ft=INOUT_OFFCOURT_MAX)
    return _track_points(found, w, h), len(found)


def track_full_local(video_path, target_fps, max_frames, corners=None):
    """Full-video tracking with our own ball tracker."""
    found, w, h = find_ball(video_path, _frame_step(video_path, target_fps), max_frames,
                            corners=corners, max_ft=INOUT_OFFCOURT_MAX)
    return _track_points(found, w, h), len(found)


''' + src[b:]

swap("import requests\n", "import requests\n\nfrom detectors import find_ball, find_people\n", "imports")

# 2. callers
swap('''        frames, total_frames, video_fps, duration = sample_frames(video_path)
        if not frames:
            raise ValueError("No frames could be extracted from the video")

        if USE_LOCAL_MODEL:
            try:
                raw = detect_balls_local(frames)
            except Exception as e:
                logger.warning(f"[INFERENCE] local model failed, falling back to colour: {e}")
                raw = detect_balls(frames)
        else:
            raw = detect_balls(frames)
''', '''        raw = None
        if USE_LOCAL_MODEL:
            try:
                raw, total_frames, video_fps, duration = detect_balls_local(video_path)
            except Exception as e:
                logger.warning(f"[INFERENCE] local model failed, falling back to colour: {e}")
        if raw is None:
            frames, total_frames, video_fps, duration = sample_frames(video_path)
            if not frames:
                raise ValueError("No frames could be extracted from the video")
            raw = detect_balls(frames)
''', "/infer")
swap("track_full(video_path, yolo_infer_safe, t_fps, FULL_MAX_FRAMES, workers=1)",
     "track_full_local(video_path, t_fps, FULL_MAX_FRAMES, corners=court)", "/track full")
swap("pts, scanned = track_window_local(video_path, start, window)",
     "pts, scanned = track_window_local(video_path, start, window, corners=court)", "/track window")
swap('        detector = "color"\n        if full:\n',
     '        detector = "color"\n        court = request.corners if request.corners and len(request.corners) == 4 else None\n        if full:\n', "/track corners")
swap("return yolo_person_infer(frame)",
     'return [p for p in find_people(frame) if p["conf"] >= PLAYERS_CONF_MIN]', "person_infer")
swap('''            # Local model path: run serially in-process (torch already uses every
            # CPU core per frame). Matches /infer's working detect_balls_local and
            # avoids driving one YOLO instance from a worker thread.
''', "", "track_full comment")

# 3. RF-DETR also sees people the old model missed: far players, but in a busy hall
#    spectators beside the court too. Leave out anyone who stays put off the court.
swap("def track_players(video_path", '''BYSTANDER_FT = 3.0        # "the same spot"
BYSTANDER_SHARE = 0.25    # there in this share of the frames = not playing


def drop_bystanders(samples, scanned):
    """Drop people parked beside the court (spectators, coach, umpire): outside a
    sideline or at a net post, and at the same spot in a quarter of the frames or
    more. Behind the baselines nobody is dropped: that is where players wait to
    serve and return."""
    def beside(s):
        at_post = abs(s["cy"] - 22.0) <= 2.0 and min(s["cx"], 20.0 - s["cx"]) <= 2.0
        return at_post or (0.0 <= s["cy"] <= 44.0 and not -1.0 <= s["cx"] <= 21.0)

    off = [s for s in samples if beside(s)]
    if not off or scanned < 20:
        return samples
    xy = np.array([[s["cx"], s["cy"]] for s in off])
    t = np.array([s["t"] for s in off])
    parked = {id(s) for s, p in zip(off, xy)
              if len(np.unique(t[np.hypot(*(xy - p).T) <= BYSTANDER_FT])) >= BYSTANDER_SHARE * scanned}
    return [s for s in samples if id(s) not in parked]


def track_players(video_path''', "track_players")
swap("    flush()\n    cap.release()\n    return samples, scanned\n",
     "    flush()\n    cap.release()\n    return drop_bystanders(samples, scanned), scanned\n", "track_players result")

left = re.findall(r"(?i).*(?:yolo|ultralytics|best\\.pt).*", src)
if left:
    sys.exit("replace_ultralytics: still mentioned: " + " | ".join(s.strip() for s in left))
ast.parse(src)
open(path, "w", encoding="utf-8").write(src)
print("replace_ultralytics: applied")
