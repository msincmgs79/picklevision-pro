"""Pass 2: draw the AI layer onto the video and encode an MP4.

Drawn: glowing team-coloured player outlines, ground rings at the feet, name
tags, the ball with a short trail, and the court lines. Everything that is a
number (speeds, rally state, charts) is drawn by the app, not burned in.
"""
from __future__ import annotations

import functools
import logging
import os
import shutil
import subprocess

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from .court import Court
from .video import FrameReader

log = logging.getLogger("mv.render")

OUT_WIDTH = int(os.getenv("VISION_OUT_WIDTH", "1280"))
# BGR. Team A = PickleVision lime, team B = indigo (the app's two accents).
TEAM_BGR = {"A": (53, 230, 163), "B": (248, 140, 129)}
LINE_BGR = (235, 245, 220)
BALL_BGR = (80, 251, 198)
FONT_PATHS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf",
]


@functools.lru_cache(maxsize=1)
def encoder() -> list[str]:
    want = os.getenv("VISION_ENCODER", "auto")
    if want in ("auto", "nvenc") and shutil.which("ffmpeg"):
        try:
            r = subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=s=320x240:d=0.2",
                                "-c:v", "h264_nvenc", "-f", "null", "-"], capture_output=True, timeout=30)
            if r.returncode == 0:
                return ["-c:v", "h264_nvenc", "-preset", "p5", "-rc", "vbr", "-cq", "27", "-b:v", "0"]
        except Exception:
            pass
    return ["-c:v", "libx264", "-preset", os.getenv("VISION_X264_PRESET", "veryfast"), "-crf", "23"]


def _font(size):
    for p in FONT_PATHS:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def make_tag(text: str, bgr, scale: float):
    """Rounded pill sprite (BGRA)."""
    f = _font(max(10, int(15 * scale)))
    pad_x, pad_y = int(9 * scale), int(4 * scale)
    tw = int(f.getlength(text))
    th = int(16 * scale)
    w, h = tw + 2 * pad_x, th + 2 * pad_y
    im = Image.new("RGBA", (w, h + int(6 * scale)), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    rgb = (bgr[2], bgr[1], bgr[0])
    d.rounded_rectangle([0, 0, w - 1, h - 1], radius=h // 2, fill=(10, 14, 26, 215), outline=rgb + (255,), width=max(1, int(2 * scale)))
    cx = w // 2
    d.polygon([(cx - int(5 * scale), h - 1), (cx + int(5 * scale), h - 1), (cx, h + int(5 * scale))], fill=rgb + (255,))
    d.text((pad_x, pad_y - int(1 * scale)), text, font=f, fill=(255, 255, 255, 255))
    a = np.array(im)
    return cv2.cvtColor(a, cv2.COLOR_RGBA2BGRA)


def paste(dst, sprite, x, y):
    h, w = sprite.shape[:2]
    H, W = dst.shape[:2]
    x0, y0 = max(0, x), max(0, y)
    x1, y1 = min(W, x + w), min(H, y + h)
    if x1 <= x0 or y1 <= y0:
        return
    s = sprite[y0 - y:y1 - y, x0 - x:x1 - x]
    a = s[:, :, 3:4].astype(np.uint16)
    roi = dst[y0:y1, x0:x1]
    roi[:] = ((s[:, :, :3].astype(np.uint16) * a + roi.astype(np.uint16) * (255 - a)) // 255).astype(np.uint8)


def static_court_layer(court: Court, W, H):
    crisp = np.zeros((H, W, 3), np.uint8)
    glow = np.zeros((H // 4, W // 4, 3), np.uint8)
    for poly in court.line_polys():
        p = poly.astype(np.int32)
        cv2.polylines(crisp, [p], False, LINE_BGR, 2, cv2.LINE_AA)
        cv2.polylines(glow, [(poly / 4).astype(np.int32)], False, (60, 230, 160), 2, cv2.LINE_AA)
    glow = cv2.GaussianBlur(glow, (0, 0), 3)
    glow = cv2.resize(glow, (W, H), interpolation=cv2.INTER_LINEAR)
    layer = cv2.addWeighted(crisp, 0.55, glow, 1.0, 0)
    return layer


def render(path, info, p1, players, tracks, ball, corners, out_path, progress=None):
    W0, H0 = info["width"], info["height"]
    scale = min(1.0, OUT_WIDTH / W0)
    W, H = int(W0 * scale) // 2 * 2, int(H0 * scale) // 2 * 2
    court = Court(corners, scale=scale)
    court_layer = static_court_layer(court, W, H)
    team_of = {p["id"]: p["team"] for p in players}
    tags = {p["id"]: make_tag((p.get("name") or p["id"])[:14], TEAM_BGR[p["team"]], max(0.8, H / 720)) for p in players}
    seg = p1.seg_every
    fps = p1.proc_fps

    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}",
           "-r", f"{fps:.6f}", "-i", "-"]
    if info.get("has_audio"):
        cmd += ["-i", path, "-map", "0:v", "-map", "1:a?", "-c:a", "aac", "-b:a", "128k", "-shortest"]
    cmd += encoder() + ["-pix_fmt", "yuv420p", "-movflags", "+faststart", out_path]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)

    def obs_at(pid, k):
        tr = tracks[pid]
        k0 = k - k % seg
        o0 = None
        for back in range(0, 3):
            o0 = tr.get(k0 - back * seg)
            if o0 is not None:
                k0 = k0 - back * seg
                break
        if o0 is None:
            return None, (0.0, 0.0)
        o1 = tr.get(k0 + seg)
        if o1 is None or k == k0:
            return o0, (0.0, 0.0)
        a = (k - k0) / seg
        return o0, ((o1.foot[0] - o0.foot[0]) * a, (o1.foot[1] - o0.foot[1]) * a)

    reader = FrameReader(path, info["fps"], fps)
    total = max(1, p1.n_frames)
    trail = []
    try:
        for k, _t, frame in reader:
            if k >= p1.n_frames:
                break
            if scale != 1.0:
                frame = cv2.resize(frame, (W, H), interpolation=cv2.INTER_AREA)
            fill = frame.copy()
            glow = np.zeros((H // 4, W // 4, 3), np.uint8)
            crisp = []
            tag_pos = []
            for pid in tracks:
                o, (dx, dy) = obs_at(pid, k)
                if o is None:
                    continue
                col = TEAM_BGR[team_of[pid]]
                off = np.array([dx, dy], np.float32)
                if o.contour is not None and len(o.contour) >= 3:
                    c = ((o.contour.astype(np.float32) + off) * scale).astype(np.int32)
                    cv2.fillPoly(fill, [c], col, cv2.LINE_AA)
                    cv2.polylines(glow, [(c / 4).astype(np.int32)], True, col, 2, cv2.LINE_AA)
                    crisp.append((c, col))
                # feet ring on the court plane
                fx, fy = (o.foot[0] + dx), (o.foot[1] + dy)
                foot_court = court.to_court([(fx * scale, fy * scale)])[0]
                for r, th in ((1.3, 2), (2.1, 1)):
                    ring = court.ring(foot_court[0], foot_court[1], r).astype(np.int32)
                    cv2.polylines(glow, [(ring / 4).astype(np.int32)], True, col, 2, cv2.LINE_AA)
                    crisp.append((ring, col if th == 2 else tuple(int(v * 0.7) for v in col)))
                x1, y1, x2, _ = (o.box + np.array([dx, dy, dx, dy])) * scale
                tag_pos.append((pid, int((x1 + x2) / 2), int(y1)))
            frame = cv2.addWeighted(fill, 0.28, frame, 0.72, 0)
            # ball + trail
            b = ball[k] if k < len(ball) else None
            if b is not None and not np.isnan(b).any():
                trail.append((k, (b * scale).astype(np.int32)))
            trail = [(kk, p) for kk, p in trail if k - kk <= int(fps * 0.25)]
            for i, (kk, p) in enumerate(trail):
                cv2.circle(glow, tuple((p / 4).astype(int)), 2, BALL_BGR, -1, cv2.LINE_AA)
            frame = cv2.add(frame, court_layer)
            g = cv2.GaussianBlur(glow, (0, 0), 2.2)
            frame = cv2.add(frame, cv2.resize(g, (W, H), interpolation=cv2.INTER_LINEAR))
            for c, col in crisp:
                cv2.polylines(frame, [c], True, col, 2, cv2.LINE_AA)
            if trail and trail[-1][0] == k:
                p = tuple(int(v) for v in trail[-1][1])
                cv2.circle(frame, p, max(6, H // 90), BALL_BGR, 2, cv2.LINE_AA)
            for pid, tx, ty in tag_pos:
                spr = tags[pid]
                paste(frame, spr, tx - spr.shape[1] // 2, ty - spr.shape[0] - 6)
            proc.stdin.write(frame.tobytes())
            if progress and k % 30 == 0:
                progress(min(1.0, k / total))
    finally:
        proc.stdin.close()
        rc = proc.wait()
    if rc != 0:
        raise RuntimeError(f"ffmpeg failed ({rc})")
    if progress:
        progress(1.0)
