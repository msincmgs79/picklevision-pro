"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

// "Stream to TV": shown only on the Competition screens that make sense on a
// venue TV. It opens a small sheet with two ways to get the rotating board
// (/tv/show) onto a screen:
//   1. Play it on this device (then mirror/cast a phone, or HDMI a laptop).
//   2. Send the link to the TV's own browser / kiosk app.
const STREAMABLE: Record<string, string> = {
  "/compete": "live",
  "/compete/live": "live",
  "/compete/draws": "draws",
  "/compete/schedule": "schedule",
  "/compete/ladder": "ladder",
};

export default function StreamButton() {
  const pathname = usePathname() ?? "";
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");
  const [canShare, setCanShare] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
    setCanShare(typeof navigator.share === "function");
  }, []);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  const start = STREAMABLE[pathname];
  if (!start) return null;

  const q = new URLSearchParams({ start });
  const d = params?.get("d");
  if (start === "draws" && d) q.set("d", d);
  const tvPath = `/tv/show?${q.toString()}`; // link for a TV: no "back" target
  q.set("from", pathname);
  const herePath = `/tv/show?${q.toString()}`;
  const tvUrl = `${origin}${tvPath}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(tvUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the link is shown on screen to type in */
    }
  };
  const share = () => navigator.share?.({ title: "PickleVision TV board", url: tvUrl }).catch(() => {});

  return (
    <>
      <button
        type="button"
        className="btn btn-sm"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        title="Show on a TV, rotating through live courts, draws, order of play and ladder results"
        style={{ flexShrink: 0 }}
      >
        <span aria-hidden="true">▭</span> Stream<span className="st-label-long"> to TV</span>
      </button>
      {open && (
        <div className="st-back" onClick={() => setOpen(false)}>
          <div className="st-sheet" role="dialog" aria-modal="true" aria-labelledby="st-title" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 id="st-title" style={{ margin: 0, fontSize: 18 }}>Stream to a TV</h2>
              <button ref={closeRef} type="button" className="btn btn-sm" onClick={() => setOpen(false)} aria-label="Close">✕</button>
            </div>
            <p style={{ margin: 0, fontSize: 13.5, color: "var(--text-muted)" }}>
              The TV board rotates live courts, draws, order of play and ladder results every 15 seconds.
            </p>
            <div className="st-opt">
              <h3>Play on this device</h3>
              <p>
                Phone: tap Play, turn the phone sideways, then use Screen Mirroring (iPhone) or Cast / Smart View (Android)
                to send it to the TV. Laptop: plug into the TV and tap Play.
              </p>
              <Link href={herePath} className="btn btn-primary" style={{ justifyContent: "center" }} onClick={() => setOpen(false)}>
                ▶ Play
              </Link>
            </div>
            <div className="st-opt">
              <h3>Open on the TV itself</h3>
              <p>Smart TV, Android TV box or kiosk app: open this link in its browser and it runs on its own.</p>
              <div className="st-url">{tvUrl}</div>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="btn btn-sm" onClick={copy} style={{ flex: 1, justifyContent: "center" }}>
                  {copied ? "Copied ✓" : "Copy link"}
                </button>
                {canShare && (
                  <button type="button" className="btn btn-sm" onClick={share} style={{ flex: 1, justifyContent: "center" }}>
                    Share link
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
