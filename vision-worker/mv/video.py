"""Video download (cached) and probing."""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import time
from urllib.parse import urlparse

import cv2
import requests

CACHE_DIR = os.getenv("VISION_CACHE_DIR", "/data/vcache")


def cache_key(url: str) -> str:
    u = urlparse(url)
    return hashlib.sha1(f"{u.netloc}{u.path}".encode()).hexdigest()[:20]


def download(url: str, progress=None) -> str:
    """Download once per object (signed-URL query strings ignored for the key)."""
    if os.path.exists(url):  # local path (tests, or a pre-copied file)
        return url
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = os.path.join(CACHE_DIR, cache_key(url) + ".mp4")
    if os.path.exists(path) and os.path.getsize(path) > 0:
        os.utime(path, None)
        return path
    tmp = path + ".part"
    with requests.get(url, stream=True, timeout=(15, 120)) as r:
        r.raise_for_status()
        total = int(r.headers.get("content-length") or 0)
        done = 0
        with open(tmp, "wb") as f:
            for chunk in r.iter_content(chunk_size=8 << 20):
                f.write(chunk)
                done += len(chunk)
                if progress and total:
                    progress(done / total)
    os.replace(tmp, path)
    return path


def prune_cache(max_age_s: int = 7 * 86400):
    if not os.path.isdir(CACHE_DIR):
        return
    now = time.time()
    for n in os.listdir(CACHE_DIR):
        p = os.path.join(CACHE_DIR, n)
        try:
            if now - os.path.getmtime(p) > max_age_s:
                os.remove(p)
        except OSError:
            pass


def probe(path: str) -> dict:
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    if fps <= 1 or fps > 240:
        fps = 30.0
    info = {
        "fps": float(fps),
        "frames": int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0),
        "width": int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)),
        "height": int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)),
    }
    cap.release()
    info["duration"] = info["frames"] / info["fps"] if info["frames"] else 0.0
    info["has_audio"] = has_audio(path)
    return info


def has_audio(path: str) -> bool:
    if not shutil.which("ffprobe"):
        return False
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "json", path],
            capture_output=True, text=True, timeout=30,
        ).stdout
        return bool(json.loads(out or "{}").get("streams"))
    except Exception:
        return False


class FrameReader:
    """Sequential reader that yields (frame_index, time_s, frame) at a target fps."""

    def __init__(self, path: str, src_fps: float, out_fps: float):
        self.cap = cv2.VideoCapture(path)
        self.src_fps = src_fps
        self.step = max(1, round(src_fps / out_fps))
        self.fps = src_fps / self.step

    def __iter__(self):
        i = 0
        k = 0
        while True:
            if i % self.step == 0:
                ok, frame = self.cap.read()
                if not ok:
                    break
                yield k, i / self.src_fps, frame
                k += 1
            else:
                if not self.cap.grab():
                    break
            i += 1
        self.cap.release()
