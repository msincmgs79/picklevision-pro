"""Model wrappers. Every model here is licensed for a paid product, except the
optional legacy ball model (see BallDetector)."""
from __future__ import annotations

import logging
import os
from dataclasses import dataclass

import cv2
import numpy as np

log = logging.getLogger("mv.models")

DEVICE = os.getenv("VISION_DEVICE", "cuda")


@dataclass
class Person:
    box: np.ndarray        # x1, y1, x2, y2 (px)
    conf: float
    mask: np.ndarray | None  # bool HxW (full frame) or None


class PersonSegmenter:
    """People with pixel masks.

    backend "rfdetr" (default): RF-DETR-Seg (Apache 2.0), COCO "person" class.
    backend "hog": OpenCV HOG boxes + elliptical masks. Test-only fallback for
    machines without the model weights; never used in production.
    """

    def __init__(self, backend: str | None = None, size: str | None = None, threshold: float | None = None):
        self.backend = (backend or os.getenv("SEG_BACKEND", "rfdetr")).lower()
        self.size = (size or os.getenv("SEG_MODEL_SIZE", "small")).lower()
        self.threshold = threshold if threshold is not None else float(os.getenv("SEG_THRESHOLD", "0.4"))
        self.name = f"{self.backend}-{self.size}" if self.backend == "rfdetr" else self.backend
        if self.backend == "rfdetr":
            import rfdetr  # noqa: WPS433

            cls = {
                "nano": rfdetr.RFDETRSegNano,
                "small": rfdetr.RFDETRSegSmall,
                "medium": rfdetr.RFDETRSegMedium,
                "large": rfdetr.RFDETRSegLarge,
            }[self.size]
            kwargs = {}
            weights = os.getenv("SEG_WEIGHTS")  # pinned local copy (file, or folder holding it)
            if weights and os.path.isdir(weights):
                import glob  # noqa: WPS433

                files = sorted(glob.glob(os.path.join(weights, "*.pth")))
                weights = files[0] if files else None
            if weights:
                kwargs["pretrain_weights"] = weights
            self.model = cls(**kwargs)
        elif self.backend == "hog":
            self.hog = cv2.HOGDescriptor()
            self.hog.setSVMDetector(cv2.HOGDescriptor_getDefaultPeopleDetector())
        else:
            raise ValueError(f"unknown SEG_BACKEND {self.backend}")

    def __call__(self, frames_bgr: list[np.ndarray]) -> list[list[Person]]:
        if self.backend == "rfdetr":
            rgb = [f[:, :, ::-1].copy() for f in frames_bgr]
            res = self.model.predict(rgb, threshold=self.threshold)
            if not isinstance(res, list):
                res = [res]
            out = []
            for det in res:
                people = []
                for i in range(len(det)):
                    if int(det.class_id[i]) != 1:  # COCO person
                        continue
                    m = det.mask[i] if det.mask is not None else None
                    people.append(Person(det.xyxy[i].astype(np.float32), float(det.confidence[i]), m))
                out.append(people)
            return out
        return [self._hog(f) for f in frames_bgr]

    def _hog(self, frame):
        h, w = frame.shape[:2]
        s = 640 / w
        small = cv2.resize(frame, (640, int(h * s)))
        rects, weights = self.hog.detectMultiScale(small, winStride=(8, 8), padding=(8, 8), scale=1.05)
        people = []
        for (x, y, rw, rh), cf in zip(rects, np.ravel(weights) if len(rects) else []):
            box = np.array([x, y, x + rw, y + rh], np.float32) / s
            mask = np.zeros((h, w), np.uint8)
            cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
            cv2.ellipse(mask, (int(cx), int(cy)), (int((box[2] - box[0]) * 0.3), int((box[3] - box[1]) * 0.45)), 0, 0, 360, 1, -1)
            people.append(Person(box, float(min(1.0, cf / 2)), mask.astype(bool)))
        return people


class BallDetector:
    """Up to 5 ball candidates per frame (best first); the pipeline picks one.

    Uses PickleVision v1 (models/best.pt, the same model the analysis backend
    uses today) through Ultralytics when BALL_MODEL points at it. Ultralytics is
    AGPL-3.0: this is a stop-gap until the TrackNetV3 (MIT) swap. With no model,
    ball features are switched off and the rest of Match Vision still works.

    BALL_BACKEND=tracknet uses our own TrackNetV3-style tracker instead (mv/tracknet.py);
    BALL_MODEL must then point at its weights. It reads the whole video itself: `tracker`.
    """

    def __init__(self):
        self.path = os.getenv("BALL_MODEL", "/models/best.pt")
        self.imgsz = int(os.getenv("BALL_IMGSZ", "1280"))
        self.conf = float(os.getenv("BALL_CONF", "0.20"))
        self.max_area = float(os.getenv("BALL_MAX_AREA", "4000"))
        self.model = None
        self.tracker = None
        self.name = "none"
        backend = os.getenv("BALL_BACKEND", "yolo").lower()
        if backend not in ("yolo", "tracknet"):
            raise ValueError(f"unknown BALL_BACKEND {backend}")
        if backend == "tracknet":
            from .tracknet import BallTracker  # noqa: WPS433

            # A missing or wrong file must stop the job, not quietly give a match with no ball.
            self.tracker = BallTracker(self.path, float(os.getenv("BALL_TRACKNET_CONF", "0.4")), DEVICE)
            self.name = "tracknet-v3-pv1"
        elif os.path.exists(self.path):
            try:
                from ultralytics import YOLO  # noqa: WPS433

                self.model = YOLO(self.path)
                self.name = "picklevision-v1"
            except Exception as e:
                log.warning("ball model unavailable: %s", e)

    @property
    def available(self) -> bool:
        return self.model is not None

    def __call__(self, frames_bgr: list[np.ndarray]):
        if self.model is None:
            return [[] for _ in frames_bgr]
        dev = 0 if DEVICE.startswith("cuda") else "cpu"
        results = self.model.predict(frames_bgr, imgsz=self.imgsz, conf=self.conf, device=dev, verbose=False)
        out = []
        for r in results:
            cands = []
            for b in r.boxes:
                x1, y1, x2, y2 = (float(v) for v in b.xyxy[0])
                if (x2 - x1) * (y2 - y1) > self.max_area:
                    continue
                cands.append(((x1 + x2) / 2, (y1 + y2) / 2, float(b.conf[0])))
            cands.sort(key=lambda c: -c[2])
            out.append(cands[:5])  # several candidates: bright shoes can outscore the real ball
        return out
