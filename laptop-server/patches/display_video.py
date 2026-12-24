"""Build-time patch: read every video as the picture users see (see display_video.py).

A match stored squashed (720x1080, shown as 720x1280) put the tapped court on the
fence (Martin, 24 Dec 2026). Fails if there is nothing to replace, so the build can't
silently skip it.
"""
import ast
import sys

for path in sys.argv[1:] or ["main.py"]:
    src = open(path, encoding="utf-8").read()
    n = src.count("cv2.VideoCapture(")
    if not n or src.count("\nimport cv2\n") != 1:
        sys.exit(f"display_video: {path} has changed; patch not applied")
    src = src.replace("cv2.VideoCapture(", "Capture(")
    src = src.replace("\nimport cv2\n", "\nimport cv2\n\nfrom display_video import Capture\n")
    ast.parse(src)
    open(path, "w", encoding="utf-8").write(src)
    print(f"display_video: applied to {path} ({n} places)")
