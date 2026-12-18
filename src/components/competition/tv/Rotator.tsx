"use client";

import Link from "next/link";
import { Children, useCallback, useEffect, useState } from "react";

// Cycles through TV slides. Each child is one full-screen board. Tap or Space
// pauses, arrows step, Escape/✕ exits back to the app. Reduced motion: slides
// still change (they're content), but without the fade.
export default function Rotator({
  children,
  labels,
  seconds,
  start,
  exitHref,
}: {
  children: React.ReactNode;
  labels: string[];
  seconds: number;
  start: number;
  exitHref: string;
}) {
  const slides = Children.toArray(children);
  const n = slides.length;
  const [i, setI] = useState(Math.min(Math.max(start, 0), n - 1));
  const [paused, setPaused] = useState(false);
  const [tick, setTick] = useState(0); // restarts the progress bar
  const [chrome, setChrome] = useState(true);

  const go = useCallback((d: number) => {
    setI((x) => (x + d + n) % n);
    setTick((t) => t + 1);
  }, [n]);

  useEffect(() => {
    if (paused || n < 2) return;
    const t = setTimeout(() => go(1), seconds * 1000);
    return () => clearTimeout(t);
  }, [i, paused, seconds, go, n, tick]);

  // Fit the 1920×1080 canvas to whatever screen this is (TV, laptop, phone).
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / 1920, window.innerHeight / 1080));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  // Hide the controls after a few seconds so the TV shows only the board.
  useEffect(() => {
    setChrome(true);
    const t = setTimeout(() => setChrome(false), 4000);
    return () => clearTimeout(t);
  }, [paused, i]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === " ") {
        e.preventDefault();
        setPaused((p) => !p);
      } else if (e.key === "Escape") window.location.href = exitHref;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, exitHref]);

  // Ask the browser for real full screen on first tap (TVs in kiosk mode
  // already are). Ignored where not allowed.
  const enterFullscreen = () => {
    if (document.fullscreenElement || !document.documentElement.requestFullscreen) return;
    document.documentElement
      .requestFullscreen()
      .then(() => {
        // Phones: turn the board sideways so it fills the TV when mirrored.
        const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
        return o?.lock?.("landscape");
      })
      .catch(() => {});
  };

  return (
    <div className="tvr" style={{ ["--tvr-s" as string]: scale } as React.CSSProperties} onClick={() => { enterFullscreen(); setPaused((p) => !p); }} onMouseMove={() => setChrome(true)}>
      {slides.map((s, k) => (
        <div key={k} className={"tvr-slide" + (k === i ? " on" : "")} aria-hidden={k !== i}>
          <div className="tvr-stage">{s}</div>
        </div>
      ))}
      {n > 1 && (
        <div className="tvr-bar" aria-hidden="true">
          <i key={`${i}-${tick}-${paused}`} style={{ animationDuration: `${seconds}s`, animationPlayState: paused ? "paused" : "running" }} />
        </div>
      )}
      <div className="tvr-turn" aria-hidden="true">Turn your phone sideways for the full board</div>
      <div className={"tvr-ctrl" + (chrome || paused ? " show" : "")} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="btn btn-sm" onClick={() => go(-1)} aria-label="Previous screen">‹</button>
        <span className="cp-mono" style={{ color: "var(--text)" }}>
          {labels[i]} · {i + 1}/{n} {paused ? "· paused" : ""}
        </span>
        <button type="button" className="btn btn-sm" onClick={() => setPaused((p) => !p)}>{paused ? "▶ Play" : "❚❚ Pause"}</button>
        <button type="button" className="btn btn-sm" onClick={() => go(1)} aria-label="Next screen">›</button>
        <Link href={exitHref} className="btn btn-sm" aria-label="Stop streaming">✕</Link>
      </div>
    </div>
  );
}
