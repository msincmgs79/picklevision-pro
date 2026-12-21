"""Paddle 'pop' detection from the soundtrack.

A pickleball hit makes a short, sharp sound in the 1.5-6 kHz band. We return
onset times; the event logic only trusts them together with the ball path,
because bounces and other courts make sounds too.
"""
from __future__ import annotations

import shutil
import subprocess

import numpy as np

SR = 16000
HOP = 80  # 5 ms


def onsets(path: str, duration: float | None = None):
    if not shutil.which("ffmpeg"):
        return np.zeros(0), np.zeros(0)
    try:
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"],
                             capture_output=True, timeout=1800).stdout
    except Exception:
        return np.zeros(0), np.zeros(0)
    if len(raw) < SR * 2:
        return np.zeros(0), np.zeros(0)
    from scipy.signal import butter, find_peaks, sosfilt  # noqa: WPS433

    x = np.frombuffer(raw, dtype=np.int16)
    sos = butter(4, [1500, 6000], btype="bandpass", fs=SR, output="sos")
    energy = []
    chunk = SR * 60
    zi = None
    for i in range(0, len(x), chunk):
        seg = x[i:i + chunk].astype(np.float32) / 32768.0
        if zi is None:
            from scipy.signal import sosfilt_zi  # noqa: WPS433

            zi = sosfilt_zi(sos) * 0.0
        y, zi = sosfilt(sos, seg, zi=zi)
        n = len(y) // HOP
        energy.append((y[: n * HOP].reshape(n, HOP) ** 2).mean(1))
    e = np.log10(np.concatenate(energy) + 1e-10)
    # onset strength: rise above the local (200 ms) background
    from scipy.ndimage import median_filter  # noqa: WPS433

    bg = median_filter(e, size=41, mode="nearest")
    strength = np.maximum(0.0, e - bg)
    med = np.median(strength)
    mad = np.median(np.abs(strength - med)) + 1e-6
    thr = max(0.6, med + 6 * mad)
    peaks, props = find_peaks(strength, height=thr, distance=int(0.12 * SR / HOP))
    return peaks * HOP / SR, props["peak_heights"]
