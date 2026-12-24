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


HDR_TRANSFERS = {"smpte2084", "arib-std-b67"}  # PQ and HLG (iPhone / Android HDR video)


def color_info(path: str) -> dict:
    if not shutil.which("ffprobe"):
        return {}
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
             "stream=color_transfer,color_primaries,color_space", "-of", "json", path],
            capture_output=True, text=True, timeout=30,
        ).stdout
        st = (json.loads(out or "{}").get("streams") or [{}])[0]
        return {k: st.get(k) for k in ("color_transfer", "color_primaries", "color_space")}
    except Exception:
        return {}


def is_hdr(path: str) -> bool:
    return color_info(path).get("color_transfer") in HDR_TRANSFERS


def _has_filter(name: str) -> bool:
    try:
        out = subprocess.run(["ffmpeg", "-hide_banner", "-filters"], capture_output=True, text=True, timeout=30).stdout
        return any(line.split()[1:2] == [name] for line in out.splitlines() if line.strip())
    except Exception:
        return False


def to_sdr(path: str, encoder_args: list[str], progress=None) -> tuple[str, bool]:
    """HDR phone video decodes grey and washed-out through OpenCV (no tone mapping),
    which hides the yellow ball. Convert it once to normal (BT.709 SDR) colour and
    cache the result next to the download. Returns (path, was_hdr)."""
    if os.getenv("VISION_HDR_TONEMAP", "1") == "0" or not shutil.which("ffmpeg") or not is_hdr(path):
        return path, False
    if not _has_filter("zscale"):
        print("[vision] HDR video but ffmpeg has no zscale; analysing as-is", flush=True)
        return path, True
    os.makedirs(CACHE_DIR, exist_ok=True)
    st = os.stat(path)
    key = hashlib.sha1(f"{os.path.abspath(path)}:{st.st_size}:{int(st.st_mtime)}".encode()).hexdigest()[:20]
    out = os.path.join(CACHE_DIR, key + ".sdr.mp4")
    if os.path.exists(out) and os.path.getsize(out) > 0:
        os.utime(out, None)
        return out, True
    vf = ("zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,"
          "tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p")
    tmp = out + ".part.mp4"
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", path, "-map", "0:v:0", "-map", "0:a?", "-vf", vf,
           *encoder_args, "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
           "-c:a", "copy", "-movflags", "+faststart", tmp]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0 or not os.path.exists(tmp):
        print(f"[vision] HDR tone-map failed, analysing as-is: {r.stderr[-400:]}", flush=True)
        try:
            os.remove(tmp)
        except OSError:
            pass
        return path, True
    os.replace(tmp, out)
    if progress:
        progress(1.0)
    return out, True


def geometry(path: str) -> dict:
    """The shape of the stored picture and of the one a browser shows (which is what users
    tap the court corners on): {stored, pixelAspect, rotation, shown}. Every phone and
    export app is different, so this is read from each video, never assumed."""
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height,sample_aspect_ratio:stream_side_data=rotation:stream_tags=rotate",
         "-of", "json", path], capture_output=True, text=True, timeout=30).stdout
    streams = json.loads(out or "{}").get("streams")
    if not streams:
        raise RuntimeError("Could not read the video.")
    st = streams[0]
    w, h = int(st["width"]), int(st["height"])
    try:
        n, d = (int(v) for v in st.get("sample_aspect_ratio", "1:1").split(":"))
        sar = n / d if n > 0 and d > 0 else 1.0
    except ValueError:
        sar = 1.0
    rot = [x["rotation"] for x in st.get("side_data_list") or [] if "rotation" in x]
    rot = int(round(float(rot[0] if rot else st.get("tags", {}).get("rotate", 0)))) % 360
    sw, sh = (w * sar, h) if sar > 1 else (w, h / sar)
    if rot in (90, 270):
        sw, sh = sh, sw
    return {"stored": [w, h], "pixelAspect": round(sar, 4), "rotation": rot, "shown": [round(sw), round(sh)]}


def to_square_pixels(path: str, encoder_args: list[str]) -> str:
    """The app's court corners are in the picture as browsers show it, but OpenCV reads the
    stored, squashed one, so the court would land in the wrong place. Stretch such a video
    once, the way browsers do, and cache it."""
    if not shutil.which("ffprobe") or abs(geometry(path)["pixelAspect"] - 1.0) < 0.005:
        return path
    os.makedirs(CACHE_DIR, exist_ok=True)
    st = os.stat(path)
    key = hashlib.sha1(f"{os.path.abspath(path)}:{st.st_size}:{int(st.st_mtime)}".encode()).hexdigest()[:20]
    out = os.path.join(CACHE_DIR, key + ".sq.mp4")
    if os.path.exists(out) and os.path.getsize(out) > 0:
        os.utime(out, None)
        return out
    vf = ("scale=w='if(gt(sar,1),2*round(iw*sar/2),iw)':h='if(lt(sar,1),2*round(ih/sar/2),ih)',"
          "setsar=1,format=yuv420p")
    tmp = out + ".part.mp4"
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", path, "-map", "0:v:0", "-map", "0:a?", "-vf", vf,
           *encoder_args, "-c:a", "copy", "-movflags", "+faststart", tmp]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0 or not os.path.exists(tmp):
        print(f"[vision] could not un-squash the video: {r.stderr[-400:]}", flush=True)
        try:
            os.remove(tmp)
        except OSError:
            pass
        # Carrying on would draw the court in the wrong place.
        raise RuntimeError("This video has a stretched picture and could not be converted.")
    os.replace(tmp, out)
    return out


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
