"use client";

import "./vision.css";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "../../lib/supabase/client";
import { VIDEO_BUCKET } from "../../lib/supabase/config";
import { clientReadUrl } from "../../lib/storage/client";
import {
  MAX_SCORE_ANGLE,
  STAGE_LABEL,
  courtLean,
  derive,
  fmtClock,
  idxAt,
  rallyAt,
  visionBase,
  visionKeys,
  type VisionJob,
  type VisionTimeline,
} from "../../lib/vision";
import { CourtHeatmap, HeadToHead, MatchFlow, PlayerCards, RallyCard, ShotDNA } from "./Panels";
import { ScoreCard } from "./ScoreCard";

interface MatchLite {
  id: string;
  title: string;
  team: string | null;
  opponent: string | null;
  video_path: string | null;
  court_corners: number[][];
  player_names: Record<string, string>;
}

const useR2 = process.env.NEXT_PUBLIC_STORAGE_BACKEND === "r2";
const jobKey = (id: string) => `pv-vision-job-${id}`;

async function uploadUrl(supabase: ReturnType<typeof createClient>, path: string, contentType: string): Promise<string> {
  if (useR2) {
    const res = await fetch("/api/storage", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "put", path, contentType }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.url) throw new Error(data?.error || "Could not get an upload link.");
    return data.url;
  }
  const { data, error } = await supabase.storage.from(VIDEO_BUCKET).createSignedUploadUrl(path, { upsert: true });
  if (error || !data?.signedUrl) throw new Error("Could not get an upload link.");
  return data.signedUrl;
}

export default function MatchVision({
  match,
  videoUrl,
  overlayUrl,
  initialTimeline = null,
}: {
  match: MatchLite;
  videoUrl: string | null;
  overlayUrl: string | null;
  initialTimeline?: VisionTimeline | null;
}) {
  const supabase = useMemo(() => createClient(), []);
  const base = visionBase();
  const [tl, setTl] = useState<VisionTimeline | null>(initialTimeline);
  const [loading, setLoading] = useState(!initialTimeline);
  const [job, setJob] = useState<VisionJob | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<"ai" | "original">("ai");
  const [t, setT] = useState(0);
  const [overlayNonce, setOverlayNonce] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pollRef = useRef<number | null>(null);
  const uploadAsked = useRef(false);
  const resume = useRef<{ time: number; play: boolean } | null>(null);
  const corners = match.court_corners || [];

  // The AI server checks the app sign-in on every job call.
  const auth = useCallback(async (): Promise<Record<string, string>> => {
    const { data } = await supabase.auth.getSession();
    const tok = data.session?.access_token;
    return tok ? { authorization: `Bearer ${tok}` } : {};
  }, [supabase]);

  const loadTimeline = useCallback(async () => {
    const res = await fetch(`/api/vision/${match.id}`, { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as VisionTimeline | null;
    if (data && Array.isArray(data.players)) {
      setTl(data);
      return data;
    }
    return null;
  }, [match.id]);

  const stopPolling = () => {
    if (pollRef.current) window.clearTimeout(pollRef.current);
    pollRef.current = null;
  };

  const poll = useCallback(
    async (jobId: string) => {
      if (!base) return;
      stopPolling();
      let next = 4000;
      try {
        const res = await fetch(`${base}/jobs/${jobId}`, { cache: "no-store", headers: await auth() });
        if (res.status === 404) {
          localStorage.removeItem(jobKey(match.id));
          setJob(null);
          setErr("The AI server lost this job. Please start Match Vision again.");
          return;
        }
        const j = (await res.json()) as VisionJob;
        setJob(j);
        if (j.status === "error") {
          localStorage.removeItem(jobKey(match.id));
          setErr(j.error || "Match Vision failed.");
          return;
        }
        if (j.status === "rendered" && !uploadAsked.current && match.video_path) {
          uploadAsked.current = true;
          const keys = visionKeys(match.video_path, match.id);
          const [overlayPut, timelinePut] = await Promise.all([
            uploadUrl(supabase, keys.overlay, "video/mp4"),
            uploadUrl(supabase, keys.timeline, "application/json"),
          ]);
          const up = await fetch(`${base}/jobs/${jobId}/upload`, {
            method: "POST",
            headers: { "content-type": "application/json", ...(await auth()) },
            body: JSON.stringify({ overlayUrl: overlayPut, timelineUrl: timelinePut }),
          });
          if (!up.ok) {
            uploadAsked.current = false;
            const d = await up.json().catch(() => ({}));
            throw new Error(d?.detail || "Saving the AI video failed.");
          }
        }
        if (j.status === "rendered" && j.uploadError) uploadAsked.current = false; // retry next poll
        if (j.status === "done") {
          localStorage.removeItem(jobKey(match.id));
          const data = await loadTimeline();
          setOverlayNonce((n) => n + 1);
          if (!data) setErr("The AI video was saved but couldn't be loaded. Refresh the page.");
          setJob(null);
          return;
        }
      } catch (e: any) {
        next = 8000; // network blip: keep trying, a bit slower
        if (e?.message && !/fetch/i.test(e.message)) setErr(e.message);
      }
      pollRef.current = window.setTimeout(() => poll(jobId), next);
    },
    [auth, base, loadTimeline, match.id, match.video_path, supabase]
  );

  // First load: a saved timeline, or a job already running for this match.
  useEffect(() => {
    let alive = true;
    if (initialTimeline) return;
    (async () => {
      const data = await loadTimeline().catch(() => null);
      if (!alive) return;
      if (!data && base) {
        let jobId = localStorage.getItem(jobKey(match.id));
        if (!jobId) {
          const r = await fetch(`${base}/jobs?matchId=${encodeURIComponent(match.id)}`, { headers: await auth() }).catch(() => null);
          const d = r && r.ok ? await r.json().catch(() => null) : null;
          const active = d?.jobs?.find((j: VisionJob) => ["queued", "running", "rendered", "uploading"].includes(j.status));
          jobId = active?.jobId || null;
        }
        if (jobId) poll(jobId);
      }
      setLoading(false);
    })();
    return () => {
      alive = false;
      stopPolling();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function start() {
    setErr(null);
    try {
      if (!base) throw new Error("The AI server address isn't set up.");
      if (!match.video_path) throw new Error("This match has no uploaded video.");
      if (corners.length !== 4) throw new Error("Calibrate the court first (tap the 4 court corners on the match page).");
      const src = await clientReadUrl(supabase, match.video_path, 3600);
      const res = await fetch(`${base}/jobs`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(await auth()) },
        body: JSON.stringify({ matchId: match.id, videoUrl: src, corners, playerNames: match.player_names || {} }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.detail || `Couldn't start Match Vision (${res.status}).`);
      localStorage.setItem(jobKey(match.id), j.jobId);
      uploadAsked.current = false;
      setJob(j);
      poll(j.jobId);
    } catch (e: any) {
      setErr(e?.message || "Couldn't reach the AI server.");
    }
  }

  // Playback clock (smooth while playing, ~10 updates a second).
  useEffect(() => {
    let raf = 0;
    let last = -1;
    const tick = () => {
      const v = videoRef.current;
      if (v && Math.abs(v.currentTime - last) >= 0.1) {
        last = v.currentTime;
        setT(v.currentTime);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [tl]);

  const seek = (s: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, Math.min(s, (v.duration || s) - 0.05));
    setT(v.currentTime);
  };

  const switchView = (next: "ai" | "original") => {
    if (next === view) return;
    const v = videoRef.current;
    resume.current = v ? { time: v.currentTime, play: !v.paused } : null;
    setView(next);
  };

  const d = useMemo(() => (tl ? derive(tl) : null), [tl]);
  const names = match.player_names || {};

  // ---------- not built yet ----------
  if (!tl || !d) {
    const pct = Math.round(((job?.progress as number) || 0) * 100);
    const noScore = (courtLean(corners) ?? 0) > MAX_SCORE_ANGLE;
    const label = job ? (job.status === "queued" ? `${STAGE_LABEL.queued}${job.queuePosition ? ` (${job.queuePosition} ahead)` : ""}` : STAGE_LABEL[job.stage || ""] || "Working") : null;
    return (
      <div className="mv">
        <div className="mv-head">
          <div>
            <div className="mv-eyebrow">Match Vision</div>
            <div className="mv-title">
              {match.title} <em>· AI playback</em>
            </div>
          </div>
          <Link href={`/matches/${match.id}`} className="btn btn-sm">← Back to match</Link>
        </div>
        <div className="mv-card mv-build">
          {loading ? (
            <p className="mv-sub">Loading…</p>
          ) : job ? (
            <>
              <h3>Building your AI playback</h3>
              <div style={{ fontWeight: 800, fontSize: 18 }}>{label}</div>
              <div className="mv-progress">
                <div style={{ width: `${Math.max(3, pct)}%` }} />
              </div>
              <div className="mv-sub">
                {pct}% · You can leave this page. Come back to this match and it picks up where it left off.
              </div>
            </>
          ) : (
            <>
              <h3>Watch your match like a broadcast</h3>
              <p style={{ color: "var(--text-muted)", marginBottom: 12, maxWidth: 560 }}>
                Match Vision finds every player and the ball, then gives you an AI version of your video with glowing player outlines and
                court lines, plus live rally, speed, distance, shot and heatmap stats as it plays.
              </p>
              {corners.length !== 4 ? (
                <p className="mv-sub" style={{ marginBottom: 12 }}>
                  First, calibrate the court on the <Link href={`/matches/${match.id}`} style={{ color: "var(--primary)" }}>match page</Link> (tap the 4 court corners).
                </p>
              ) : noScore ? (
                <p className="mv-warn">
                  <b>This video won&apos;t get an automatic score.</b> It wasn&apos;t filmed from behind the baseline. You&apos;ll still get
                  rallies, shots and player stats.
                </p>
              ) : null}
              <button className="btn btn-primary" onClick={start} disabled={!videoUrl || corners.length !== 4} style={{ opacity: !videoUrl || corners.length !== 4 ? 0.6 : 1 }}>
                Build Match Vision
              </button>
              <div className="mv-note">Takes roughly as long as the match itself on today&apos;s AI server.</div>
            </>
          )}
          {err && <div className="mv-err">{err}</div>}
        </div>
      </div>
    );
  }

  // ---------- playback ----------
  const idx = idxAt(tl, t);
  const { inPlay, rally, next, unsure } = rallyAt(tl, t);
  const src = view === "ai" && overlayUrl ? overlayUrl : videoUrl;
  const dur = tl.video.duration || 1;
  const prevRally = [...tl.rallies].reverse().find((r) => r.start < t - 1.5);
  const nextRally = tl.rallies.find((r) => r.start > t + 0.5);

  return (
    <div className="mv">
      <div className="mv-head">
        <div>
          <div className="mv-eyebrow">Match Vision · AI match intelligence</div>
          <div className="mv-title">
            {match.title}
            {match.team && match.opponent ? <em> · {match.team} v {match.opponent}</em> : null}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <div className="mv-toggle">
            <button className={view === "ai" ? "on" : ""} onClick={() => switchView("ai")}>AI view</button>
            <button className={view === "original" ? "on" : ""} onClick={() => switchView("original")}>Original</button>
          </div>
          <button className="btn btn-sm" onClick={() => { setTl(null); start(); }} title="Build Match Vision again for this match">↻ Rebuild</button>
          <Link href={`/matches/${match.id}`} className="btn btn-sm">← Match</Link>
        </div>
      </div>

      <div className="mv-grid">
        <div className="mv-main">
          <div className="mv-card mv-video">
            <video
              key={`${view}-${overlayNonce}`}
              ref={videoRef}
              src={src || undefined}
              controls
              playsInline
              preload="metadata"
              onLoadedMetadata={(e) => {
                const r = resume.current;
                if (r) {
                  e.currentTarget.currentTime = r.time;
                  if (r.play) e.currentTarget.play().catch(() => {});
                  resume.current = null;
                }
              }}
            />
            <div className="mv-banner">
              <span className={`mv-dot ${inPlay ? "live" : ""}`} />
              {tl.rallies.length && !(unsure && !inPlay) ? (inPlay && rally ? `RALLY ${rally.n} · IN PLAY · ${fmtClock(t - rally.start)}` : "BETWEEN POINTS") : `MATCH VISION · ${fmtClock(t)}`}
            </div>
            <div className="mv-bar">
              <button className="mv-chip" disabled={!prevRally} onClick={() => prevRally && seek(prevRally.start)}>‹ Rally</button>
              <div
                className="mv-strip"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  seek(((e.clientX - r.left) / r.width) * dur);
                }}
                title="Rallies (tap to jump)"
              >
                {tl.rallies.map((r) => (
                  <div key={r.n} className="r" style={{ left: `${(r.start / dur) * 100}%`, width: `${Math.max(0.3, ((r.end - r.start) / dur) * 100)}%` }} />
                ))}
                <div className="ph" style={{ left: `${(t / dur) * 100}%` }} />
              </div>
              <button className="mv-chip" disabled={!nextRally} onClick={() => nextRally && seek(nextRally.start)}>Rally ›</button>
              <span className="mv-sub">{tl.rallies.length} rallies</span>
            </div>
          </div>
          <div className="mv-row3">
            <MatchFlow tl={tl} t={t} onSeek={seek} />
            <ShotDNA tl={tl} d={d} t={t} />
            <HeadToHead tl={tl} d={d} idx={idx} t={t} />
          </div>
        </div>
        <div className="mv-side">
          <ScoreCard tl={tl} t={t} />
          <RallyCard tl={tl} t={t} inPlay={inPlay} rally={rally} next={next} unsure={unsure} />
          <PlayerCards tl={tl} d={d} idx={idx} t={t} names={names} />
          <CourtHeatmap tl={tl} idx={idx} />
        </div>
      </div>
      <div className="mv-note" style={{ marginTop: 10 }}>
        Stats are estimated from single-camera video. Shot types are AI guesses and improve as we train on more matches.
        {err ? <span style={{ color: "var(--poor)" }}> {err}</span> : null}
      </div>
    </div>
  );
}
