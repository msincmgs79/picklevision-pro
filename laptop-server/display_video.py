"""Read videos as the picture users see.

The app's court corners are tapped on the picture a browser shows. Some exports
(HandBrake's for one) store a squashed picture and tell the player to stretch it back;
OpenCV ignores that, so the corners would land in the wrong place. Capture is
cv2.VideoCapture with that stretch applied. It is read from each video, and videos
with normal pixels are passed through untouched. (OpenCV applies phone rotation itself.)
"""
import json
import subprocess

import cv2


def shown_size(path):
    """(width, height) a browser shows, or None when the stored picture is already that."""
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height,sample_aspect_ratio:stream_side_data=rotation:stream_tags=rotate",
         "-of", "json", path], capture_output=True, text=True, timeout=30).stdout
    streams = json.loads(out or "{}").get("streams")
    if not streams:
        return None   # not a readable video: VideoCapture reports that
    st = streams[0]
    try:
        n, d = (int(v) for v in st.get("sample_aspect_ratio", "1:1").split(":"))
    except ValueError:
        return None
    if n <= 0 or d <= 0 or abs(n / d - 1) < 0.005:
        return None
    w, h, sar = int(st["width"]), int(st["height"]), n / d
    w, h = (w * sar, h) if sar > 1 else (w, h / sar)
    rot = [x["rotation"] for x in st.get("side_data_list") or [] if "rotation" in x]
    rot = int(round(float(rot[0] if rot else st.get("tags", {}).get("rotate", 0)))) % 360
    if rot in (90, 270):
        w, h = h, w
    return round(w), round(h)


class Capture:
    def __init__(self, path):
        self._cap = cv2.VideoCapture(path)
        self._size = shown_size(path)

    def _show(self, ok, frame):
        if ok and frame is not None and self._size:
            frame = cv2.resize(frame, self._size, interpolation=cv2.INTER_LINEAR)
        return ok, frame

    def read(self):
        return self._show(*self._cap.read())

    def retrieve(self):
        return self._show(*self._cap.retrieve())

    def get(self, prop):
        if self._size and prop == cv2.CAP_PROP_FRAME_WIDTH:
            return float(self._size[0])
        if self._size and prop == cv2.CAP_PROP_FRAME_HEIGHT:
            return float(self._size[1])
        return self._cap.get(prop)

    def __getattr__(self, name):   # grab, set, isOpened, release
        return getattr(self._cap, name)
