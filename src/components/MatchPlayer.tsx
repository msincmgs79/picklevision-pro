"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "../lib/supabase/client";
import { clientReadUrl, clientDelete } from "../lib/storage/client";
import { isPlausibleBall } from "../lib/court";
import { spendCredit } from "../lib/plan";
import { uploadVideo } from "../lib/upload";
import {
  inferEndpointPublic,
  shotEndpointPublic,
  trackEndpointPublic,
  playersEndpointPublic,
  playerBreakdownEndpointPublic,
  playerBreakdownStatusPublic,
  reelEndpointPublic,
  type InferenceResult,
  type ShotAnalysisResult,
  type TrackResult,
  type PlayerCoverage,
  type PlayerCard,
  type RatingsRollup,
} from "../lib/analysis";
import TrajectoryMap3D from "./TrajectoryMap3D";
import { enablePush, isPushEnabled, notify, pushSupported } from "../lib/push";
import { analyzeRallies } from "../lib/rallies";
import MatchReport from "./MatchReport";
import CoachChat from "./CoachChat";
import { generateReportPdf } from "../lib/pdfReport";

interface Bookmark {
  id: string;
  t: number;
  label: string | null;
}

export default function MatchPlayer({
  match,
  videoUrl,
  initialBookmarks,
  rollup,
}: {
  match: any;
  videoUrl: string | null;
  initialBookmarks: Bookmark[];
  rollup?: RatingsRollup | null;
}) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);

  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(match.duration_seconds || 0);
  const [drawMode, setDrawMode] = useState(false);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>(initialBookmarks);
  const [deleting, setDeleting] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<InferenceResult | null>(
    (match.ball_analysis as InferenceResult) || null
  );
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [shotBusy, setShotBusy] = useState(false);
  const [shot, setShot] = useState<ShotAnalysisResult | null>(
    (match.shot_analysis as ShotAnalysisResult) || null
  );
  const [shotError, setShotError] = useState<string | null>(null);
  const [corners, setCorners] = useState<number[][]>(
    Array.isArray(match.court_corners) ? match.court_corners : []
  );
  const [calibrating, setCalibrating] = useState(false);
  const [vdims, setVdims] = useState<{ w: number; h: number } | null>(null);
  const [tracking, setTracking] = useState(false);
  const [track, setTrack] = useState<TrackResult | null>(null);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [trackView, setTrackView] = useState<"3d" | "top" | "side">("top");
  const [players, setPlayers] = useState<PlayerCoverage | null>(null);
  const [playersBusy, setPlayersBusy] = useState(false);
  const [playersErr, setPlayersErr] = useState<string | null>(null);
  const [playerBreakdown, setPlayerBreakdown] = useState<PlayerCard[] | null>(
    ((match as { player_breakdown?: PlayerCard[] }).player_breakdown) || null
  );
  const [playerNames, setPlayerNames] = useState<Record<string, string>>(
    ((match as { player_names?: Record<string, string> }).player_names) || {}
  );
  // User-set ratings that OVERRIDE the AI suggestion (kept separate so re-running
  // never wipes them). slot -> rating.
  const [playerRatings, setPlayerRatings] = useState<Record<string, number>>(
    ((match as { player_ratings?: Record<string, number> }).player_ratings) || {}
  );
  const [prBusy, setPrBusy] = useState(false);
  const [prErr, setPrErr] = useState<string | null>(null);
  // Which analyses have used their included (free, first) run for this match.
  // The first run of each kind comes with the upload; re-runs spend a credit.
  const [runsUsed, setRunsUsed] = useState<Record<string, boolean>>(() => ({
    ...(((match as { analysis_runs?: Record<string, boolean> }).analysis_runs) || {}),
    ...(match.ball_analysis ? { ball: true } : {}),
    ...(match.shot_analysis ? { shot: true } : {}),
    ...((match as { player_breakdown?: unknown }).player_breakdown ? { playerRatings: true } : {}),
  }));
  const [isPlaying, setIsPlaying] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"coach" | "insights" | "shots" | "trajectories" | "rallies" | "players" | "bookmarks">("insights");
  const [editing, setEditing] = useState(false);
  const [metaTitle, setMetaTitle] = useState(match.title || "");
  const [metaTeam, setMetaTeam] = useState(match.team || "");
  const [result, setResult] = useState<string | null>((match as { result?: string }).result ?? null);
  const [metaOpp, setMetaOpp] = useState(match.opponent || "");
  const [pushOn, setPushOn] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const reportRef = useRef<HTMLDivElement | null>(null);
  const [mounted, setMounted] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareErr, setShareErr] = useState<string | null>(null);
  const [shared, setShared] = useState<boolean>(!!(match as { shared?: boolean }).shared);
  const [shareToken, setShareToken] = useState<string | null>((match as { share_token?: string }).share_token ?? null);
  const [shareCopied, setShareCopied] = useState(false);
  const [roster, setRoster] = useState<{ id: string; name: string }[]>([]);
  const [studentId, setStudentId] = useState<string | null>((match as { student_id?: string }).student_id ?? null);
  const [reelActive, setReelActive] = useState(false);
  const [reelQueue, setReelQueue] = useState<{ start: number; end: number }[]>([]);
  const [reelIdx, setReelIdx] = useState(0);
  const [reelDownloading, setReelDownloading] = useState(false);
  const [reelMsg, setReelMsg] = useState<string | null>(null);
  const [reelSharing, setReelSharing] = useState(false);
  const [reelShareUrl, setReelShareUrl] = useState<string | null>(null);
  const [reelShareCopied, setReelShareCopied] = useState(false);

  const supabase = createClient();
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

  // Restore a previously-computed full-video track so re-opening the match
  // shows the map instantly without re-spending credits.
  useEffect(() => {
    try {
      const cached = localStorage.getItem(`pv_track_${match.id}`);
      if (cached) { setTrack(JSON.parse(cached)); setRunsUsed((r) => ({ ...r, track: true })); }
      const pc = localStorage.getItem(`pv_players_${match.id}`);
      if (pc) { setPlayers(JSON.parse(pc)); setRunsUsed((r) => ({ ...r, players: true })); }
    } catch {}
  }, [match.id]);

  useEffect(() => {
    isPushEnabled().then(setPushOn);
  }, []);

  // Render the off-screen PDF report only after mount — it uses locale/date
  // formatting that would otherwise cause SSR hydration mismatches.
  useEffect(() => setMounted(true), []);

  // Load the signed-in coach's roster so they can tag this match to a student.
  // Non-coaches (no roster) simply see no control.
  useEffect(() => {
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return;
      const { data } = await supabase
        .from("students")
        .select("id,name")
        .eq("coach_id", auth.user.id)
        .order("created_at", { ascending: true });
      if (data) setRoster(data as { id: string; name: string }[]);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => setTime(v.currentTime);
    const onMeta = () => {
      setDuration(v.duration || duration);
      if (v.videoWidth) setVdims({ w: v.videoWidth, h: v.videoHeight });
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    v.addEventListener("timeupdate", onTime);
    v.addEventListener("loadedmetadata", onMeta);
    v.addEventListener("play", onPlay);
    v.addEventListener("pause", onPause);
    return () => {
      v.removeEventListener("timeupdate", onTime);
      v.removeEventListener("loadedmetadata", onMeta);
      v.removeEventListener("play", onPlay);
      v.removeEventListener("pause", onPause);
    };
  }, [duration]);

  // keyboard shortcuts: space = play/pause, ←/→ = seek 5s, , / . = frame-step
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
      const v = videoRef.current;
      if (!v) return;
      if (e.code === "Space") { e.preventDefault(); togglePlay(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); seek(Math.max(0, v.currentTime - 5)); }
      else if (e.key === "ArrowRight") { e.preventDefault(); seek(Math.min(duration, v.currentTime + 5)); }
      else if (e.key === ",") seek(Math.max(0, v.currentTime - 1 / 30));
      else if (e.key === ".") seek(Math.min(duration, v.currentTime + 1 / 30));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [duration]);

  function seek(t: number) {
    if (videoRef.current) videoRef.current.currentTime = t;
    setTime(t);
  }
  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play();
    else v.pause();
  }
  // Download the highlight moments as one stitched .mp4 (backend ffmpeg via /reel).
  async function downloadReel(segments: { start: number; end: number }[]) {
    if (segments.length === 0 || !videoUrl || reelDownloading) return;
    const endpoint = reelEndpointPublic();
    if (!endpoint) {
      setReelMsg("Video backend isn't configured.");
      return;
    }
    setReelDownloading(true);
    setReelMsg(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoUrl, segments }),
      });
      if (!res.ok) {
        let m = "Couldn't build the reel.";
        try {
          m = (await res.json())?.detail || m;
        } catch {
          /* non-JSON error body */
        }
        throw new Error(m);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const safe = (metaTitle || "match").replace(/[^\w\- ]+/g, "").trim().slice(0, 60) || "match";
      a.download = `${safe} - highlights.mp4`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setReelMsg(`Downloaded ${segments.length} moment${segments.length === 1 ? "" : "s"} as a clip.`);
    } catch (e) {
      setReelMsg(e instanceof Error ? e.message : "Couldn't build the reel.");
    } finally {
      setReelDownloading(false);
    }
  }

  // Create a shareable /r/<token> link: build the clip, upload it to storage,
  // then save a reel row. The public page reads it via the service role.
  async function shareReel(segments: { start: number; end: number }[]) {
    if (segments.length === 0 || !videoUrl || reelSharing) return;
    const endpoint = reelEndpointPublic();
    if (!endpoint) {
      setReelMsg("Video backend isn't configured.");
      return;
    }
    setReelSharing(true);
    setReelMsg(null);
    setReelShareUrl(null);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) throw new Error("Please sign in first.");

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoUrl, segments }),
      });
      if (!res.ok) {
        let m = "Couldn't build the reel.";
        try {
          m = (await res.json())?.detail || m;
        } catch {
          /* non-JSON error body */
        }
        throw new Error(m);
      }
      const blob = await res.blob();

      const key = `${uid}/reels/${crypto.randomUUID()}.mp4`;
      const file = new File([blob], "reel.mp4", { type: "video/mp4" });
      await uploadVideo(supabase, file, key, () => {});

      const bytes = new Uint8Array(12);
      crypto.getRandomValues(bytes);
      let bin = "";
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      const token = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

      const totalSecs = segments.reduce((s, g) => s + Math.max(0, g.end - g.start), 0);
      const { error } = await supabase.from("reels").insert({
        user_id: uid,
        match_id: match.id,
        share_token: token,
        storage_key: key,
        title: metaTitle || "Highlight reel",
        seconds: Math.round(totalSecs),
        moments: segments.length,
      });
      if (error) throw new Error(error.message);

      setReelShareUrl(`${window.location.origin}/r/${token}`);
    } catch (e) {
      setReelMsg(e instanceof Error ? e.message : "Couldn't create the share link.");
    } finally {
      setReelSharing(false);
    }
  }

  // Highlight reel — play a sequence of moments back-to-back, hands-free.
  function playReel(segments: { start: number; end: number }[]) {
    if (segments.length === 0) return;
    setReelQueue(segments);
    setReelIdx(0);
    setReelActive(true);
    seek(segments[0].start);
    videoRef.current?.play();
  }
  function stopReel() {
    setReelActive(false);
    videoRef.current?.pause();
  }
  // Advance the reel when the current segment finishes.
  useEffect(() => {
    if (!reelActive || reelQueue.length === 0) return;
    const seg = reelQueue[reelIdx];
    if (!seg) return;
    if (time >= seg.end) {
      const next = reelIdx + 1;
      if (next < reelQueue.length) {
        setReelIdx(next);
        seek(reelQueue[next].start);
      } else {
        setReelActive(false);
        videoRef.current?.pause();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [time, reelActive, reelIdx, reelQueue]);
  function scrubAt(e: React.PointerEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    seek(frac * (duration || 0));
  }
  async function saveMeta() {
    setEditing(false);
    const base = { title: metaTitle.trim() || "Untitled match", team: metaTeam.trim(), opponent: metaOpp.trim() };
    const { error } = await supabase.from("matches").update({ ...base, result }).eq("id", match.id);
    // `result` column may not exist yet — still save the rest so editing works.
    if (error) await supabase.from("matches").update(base).eq("id", match.id);
  }
  const metaInput: React.CSSProperties = {
    background: "var(--surface-2)", border: "1px solid var(--border-light)", borderRadius: 8,
    padding: "8px 11px", color: "var(--text)", fontSize: 14, fontFamily: "inherit", flex: 1, minWidth: 0,
  };

  // ---- drawing ----
  function pos(e: React.PointerEvent) {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
  }
  function down(e: React.PointerEvent) {
    if (!drawMode) return;
    drawing.current = true;
    const ctx = canvasRef.current!.getContext("2d")!;
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  }
  function move(e: React.PointerEvent) {
    if (!drawMode || !drawing.current) return;
    const ctx = canvasRef.current!.getContext("2d")!;
    const p = pos(e);
    ctx.strokeStyle = "#a3e635";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  const up = () => (drawing.current = false);
  function clearDraw() {
    const c = canvasRef.current;
    if (c) c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
  }

  // ---- bookmarks ----
  async function addBookmark() {
    const t = Math.round(time);
    const label = `Mark @ ${fmt(t)}`;
    const { data, error } = await supabase
      .from("bookmarks")
      .insert({ match_id: match.id, t, label })
      .select()
      .single();
    if (!error && data) setBookmarks((b) => [...b, data].sort((a, z) => a.t - z.t));
  }
  async function removeBookmark(id: string) {
    setBookmarks((b) => b.filter((x) => x.id !== id));
    await supabase.from("bookmarks").delete().eq("id", id);
  }

  // ---- court calibration (for accurate in/out) ----
  function clickToNative(e: React.MouseEvent): number[] | null {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return null;
    const rect = v.getBoundingClientRect();
    const scale = Math.min(rect.width / v.videoWidth, rect.height / v.videoHeight);
    const offX = (rect.width - v.videoWidth * scale) / 2;
    const offY = (rect.height - v.videoHeight * scale) / 2;
    const x = Math.max(0, Math.min(v.videoWidth, (e.clientX - rect.left - offX) / scale));
    const y = Math.max(0, Math.min(v.videoHeight, (e.clientY - rect.top - offY) / scale));
    return [Math.round(x), Math.round(y)];
  }
  async function handleCalibClick(e: React.MouseEvent) {
    if (!calibrating) return;
    const p = clickToNative(e);
    if (!p) return;
    const next = [...corners, p];
    setCorners(next);
    if (next.length >= 4) {
      setCalibrating(false);
      await supabase.from("matches").update({ court_corners: next }).eq("id", match.id);
    }
  }
  function startCalibration() {
    setCorners([]);
    setCalibrating(true);
    videoRef.current?.pause();
  }

  async function deleteMatch() {
    if (!confirm("Delete this match and its video? This cannot be undone.")) return;
    setDeleting(true);
    if (match.video_path) await clientDelete(supabase, match.video_path);
    await supabase.from("matches").delete().eq("id", match.id);
    router.push("/matches");
    router.refresh();
  }

  // The first run of each analysis is included with the upload; re-runs spend a
  // top-up credit (protects margin). Fails open until billing is live.
  const OUT_OF_CREDITS =
    "You're out of credits — the first run of each analysis is included; re-runs use 1 credit. Buy credits or upgrade from the Upgrade page.";
  async function authorizeRun(kind: string): Promise<boolean> {
    if (!runsUsed[kind]) return true; // included first run
    return (await spendCredit(supabase)) === "ok"; // re-run → spend a credit
  }
  async function markRunUsed(kind: string) {
    if (runsUsed[kind]) return;
    const next = { ...runsUsed, [kind]: true };
    setRunsUsed(next);
    try {
      await supabase.from("matches").update({ analysis_runs: next }).eq("id", match.id);
    } catch {}
  }

  // Download a PDF coaching report. First export per match is included; re-exports
  // spend a credit (same model as the analyses).
  async function downloadPdf() {
    setPdfError(null);
    if (!shot?.analysis && !analysis && !players) {
      setPdfError("Run the AI shot breakdown or ball map first, then download the report.");
      return;
    }
    setPdfBusy(true);
    try {
      if (!(await authorizeRun("pdf"))) { setPdfError(OUT_OF_CREDITS); return; }
      const el = reportRef.current;
      if (!el) throw new Error("Report isn't ready — try again in a moment.");
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const safe = (metaTitle || "match").replace(/[^\w\- ]+/g, "").trim().slice(0, 60) || "match";
      await generateReportPdf(el, `PickleVision - ${safe} - coaching report.pdf`);
      await markRunUsed("pdf");
    } catch (e: any) {
      setPdfError(e?.message || "Couldn't generate the PDF. Please try again.");
    } finally {
      setPdfBusy(false);
    }
  }

  // Public share link: turn a live, no-login /s/<token> page on or off for this
  // match. The page shows only the AI summary — never the video.
  async function toggleShare(enabled: boolean) {
    setShareBusy(true);
    setShareErr(null);
    try {
      const res = await fetch("/api/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ matchId: match.id, enabled }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Couldn't update sharing.");
      setShared(!!data.shared);
      if (data.token) setShareToken(data.token);
    } catch (e: any) {
      setShareErr(e?.message || "Couldn't update sharing.");
    } finally {
      setShareBusy(false);
    }
  }

  async function copyShareUrl() {
    if (!shareToken) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/s/${shareToken}`);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2000);
    } catch {}
  }

  // Tag this match to a roster student (or clear it). Owner can update their own match.
  async function assignStudent(id: string | null) {
    setStudentId(id);
    try {
      await supabase.from("matches").update({ student_id: id }).eq("id", match.id);
    } catch {
      /* non-fatal — the select reflects the attempted value */
    }
  }

  async function runAnalysis() {
    setAnalyzing(true);
    setAnalysisError(null);
    try {
      if (!(await authorizeRun("ball"))) { setAnalysisError(OUT_OF_CREDITS); return; }
      const endpoint = inferEndpointPublic();
      if (!endpoint) throw new Error("Inference service URL is not configured.");
      if (!match.video_path) throw new Error("This match has no uploaded video.");

      // Sign the private video URL, then call the service directly.
      const videoUrl = await clientReadUrl(supabase, match.video_path, 600);

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          videoUrl,
          corners: corners.length === 4 ? corners : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.detail || data?.error || `Inference failed (${res.status}).`);
      setAnalysis(data);
      // Persist so it doesn't re-run on every visit (ignore errors so a failed
      // save never hides a good result).
      await supabase
        .from("matches")
        .update({ ball_analysis: data, ball_analyzed_at: new Date().toISOString() })
        .eq("id", match.id);
      await markRunUsed("ball");
    } catch (e: any) {
      setAnalysisError(e?.message || "Analysis failed.");
    } finally {
      setAnalyzing(false);
    }
  }

  async function runShotAnalysis() {
    setShotBusy(true);
    setShotError(null);
    try {
      if (!(await authorizeRun("shot"))) { setShotError(OUT_OF_CREDITS); return; }
      const endpoint = shotEndpointPublic();
      if (!endpoint) throw new Error("Shot-analysis URL is not configured.");
      if (!match.video_path) throw new Error("This match has no uploaded video.");
      const videoUrl = await clientReadUrl(supabase, match.video_path, 600);

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ videoUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.detail || data?.error || `Analysis failed (${res.status}).`);
      setShot(data);
      await supabase
        .from("matches")
        .update({ shot_analysis: data, shot_analyzed_at: new Date().toISOString() })
        .eq("id", match.id);
      await markRunUsed("shot");
    } catch (e: any) {
      setShotError(e?.message || "Shot analysis failed.");
    } finally {
      setShotBusy(false);
    }
  }

  async function runTracking(full = false) {
    setTracking(true);
    setTrackError(null);
    try {
      if (full && !(await authorizeRun("track"))) { setTrackError(OUT_OF_CREDITS); return; }
      const endpoint = trackEndpointPublic();
      if (!endpoint) throw new Error("Tracking service URL is not configured.");
      if (!match.video_path) throw new Error("This match has no uploaded video.");
      const videoUrl = await clientReadUrl(supabase, match.video_path, 900);

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          videoUrl,
          corners: corners.length === 4 ? corners : undefined,
          startSec: full ? 0 : Math.floor(time),
          windowSec: 20,
          fullVideo: full,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.detail || data?.error || `Tracking failed (${res.status}).`);
      setTrack(data);
      // Cache full-video results so re-opening the match doesn't re-spend credits.
      if (full) {
        try { localStorage.setItem(`pv_track_${match.id}`, JSON.stringify(data)); } catch {}
        if (pushOn) notify("Ball map ready 🎾", "Your full-match ball trajectories are ready to view.", `/matches/${match.id}`);
        await markRunUsed("track");
      }
    } catch (e: any) {
      setTrackError(e?.message || "Tracking failed.");
    } finally {
      setTracking(false);
    }
  }

  async function runPlayers() {
    setPlayersBusy(true);
    setPlayersErr(null);
    try {
      if (!(await authorizeRun("players"))) { setPlayersErr(OUT_OF_CREDITS); return; }
      const endpoint = playersEndpointPublic();
      if (!endpoint) throw new Error("Player tracking service URL is not configured.");
      if (!match.video_path) throw new Error("This match has no uploaded video.");
      if (corners.length !== 4) throw new Error("Calibrate the court first — player coverage needs the 4 court corners.");
      const videoUrl = await clientReadUrl(supabase, match.video_path, 900);
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ videoUrl, corners }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.detail || data?.error || `Player tracking failed (${res.status}).`);
      setPlayers(data);
      try { localStorage.setItem(`pv_players_${match.id}`, JSON.stringify(data)); } catch {}
      if (pushOn) notify("Player coverage ready 🏃", "Your court-coverage map is ready to view.", `/matches/${match.id}`);
      await markRunUsed("players");
    } catch (e: any) {
      setPlayersErr(e?.message || "Player tracking failed.");
    } finally {
      setPlayersBusy(false);
    }
  }

  async function runPlayerBreakdown() {
    setPrBusy(true);
    setPrErr(null);
    try {
      if (!(await authorizeRun("playerRatings"))) { setPrErr(OUT_OF_CREDITS); return; }
      const endpoint = playerBreakdownEndpointPublic();
      if (!endpoint) throw new Error("Player analysis service URL is not configured.");
      if (!match.video_path) throw new Error("This match has no uploaded video.");
      if (corners.length !== 4) throw new Error("Calibrate the court first — per-player ratings need the 4 court corners.");
      const videoUrl = await clientReadUrl(supabase, match.video_path, 900);

      // Start the background job — this returns immediately with a jobId.
      const startRes = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ videoUrl, corners, playerNames }),
      });
      const startData = await startRes.json().catch(() => ({}));
      if (!startRes.ok) throw new Error(startData?.detail || startData?.error || `Player analysis failed (${startRes.status}).`);

      // Poll the job until it's done. (An older backend returns the result inline,
      // with no jobId — handle that too so a deploy mismatch doesn't break.)
      const data = startData?.jobId ? await pollPlayerBreakdown(startData.jobId) : startData;

      const cards: PlayerCard[] = data.players || [];
      setPlayerBreakdown(cards);
      await supabase
        .from("matches")
        .update({ player_breakdown: cards, player_analyzed_at: new Date().toISOString() })
        .eq("id", match.id);
      if (pushOn) notify("Player ratings ready 🏅", "Your per-player breakdown is ready to view.", `/matches/${match.id}`);
      await markRunUsed("playerRatings");
    } catch (e: any) {
      setPrErr(e?.message || "Player analysis failed.");
    } finally {
      setPrBusy(false);
    }
  }

  // Poll the per-player breakdown job until it finishes. Each poll is a quick
  // request, so a multi-minute analysis never trips the browser's fetch timeout
  // the way one long request did ("failed to fetch"). The polling also keeps the
  // serverless backend awake until the job completes — so keep this tab open.
  async function pollPlayerBreakdown(jobId: string): Promise<any> {
    const statusUrl = playerBreakdownStatusPublic();
    if (!statusUrl) throw new Error("Player analysis service URL is not configured.");
    const INTERVAL_MS = 8000;
    const deadline = Date.now() + 25 * 60 * 1000; // give up after 25 min
    let misses = 0;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, INTERVAL_MS));
      let res: Response;
      try {
        res = await fetch(`${statusUrl}?jobId=${encodeURIComponent(jobId)}`);
      } catch {
        if (++misses > 10) throw new Error("Lost connection to the analysis service — please try again.");
        continue; // transient network blip — keep polling
      }
      misses = 0;
      if (res.status === 404) throw new Error("The analysis job expired — please run it again.");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) continue; // transient server hiccup — keep polling
      if (data?.status === "error") throw new Error(data?.error || "Player analysis failed.");
      if (data?.status === "done" || Array.isArray(data?.players)) return data;
      // status === "running" → keep polling
    }
    throw new Error("Player analysis is taking longer than expected — please try again.");
  }

  // Rename a player slot; persist independently so re-running never wipes names.
  async function savePlayerName(slot: string, name: string) {
    const next = { ...playerNames, [slot]: name };
    setPlayerNames(next);
    setPlayerBreakdown((prev) => (prev ? prev.map((c) => (c.slot === slot ? { ...c, name } : c)) : prev));
    try {
      await supabase.from("matches").update({ player_names: next }).eq("id", match.id);
    } catch {}
  }

  // Override a player's rating with your own (you watched the match). Empty clears
  // it back to the AI suggestion. Persisted separately from the analysis result.
  async function savePlayerRating(slot: string, value: number | null) {
    const next = { ...playerRatings };
    if (value == null || Number.isNaN(value)) delete next[slot];
    else next[slot] = Math.max(2, Math.min(8, value));
    setPlayerRatings(next);
    try {
      await supabase.from("matches").update({ player_ratings: next }).eq("id", match.id);
    } catch {}
  }

  // A skill bar's displayed value: when you've set your own overall rating, shift
  // every sub-skill by the same delta (your rating − the AI's average) so the 5
  // skills track your number while keeping the player's strength/weakness shape.
  const shownSkill = (p: PlayerCard, k: string): number | undefined => {
    const raw = (p.ratings as Record<string, number | undefined>)?.[k];
    if (typeof raw !== "number") return undefined;
    const userR = playerRatings[p.slot];
    return typeof userR === "number" && typeof p.rating === "number"
      ? Math.max(2, Math.min(8, raw + (userR - p.rating)))
      : raw;
  };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Link href="/matches" className="dim" style={{ fontSize: 13 }}>← My Matches</Link>
          {editing ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8, maxWidth: 480 }}>
              <input value={metaTitle} onChange={(e) => setMetaTitle(e.target.value)} placeholder="Match title" style={{ ...metaInput, fontSize: 17, fontWeight: 700 }} />
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input value={metaTeam} onChange={(e) => setMetaTeam(e.target.value)} placeholder="Your team" style={metaInput} />
                <span className="dim">vs</span>
                <input value={metaOpp} onChange={(e) => setMetaOpp(e.target.value)} placeholder="Opponent" style={metaInput} />
              </div>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <span className="dim" style={{ fontSize: 12.5, marginRight: 2 }}>Result</span>
                {[{ v: "win", label: "Win" }, { v: "loss", label: "Loss" }, { v: null, label: "—" }].map((o) => (
                  <button
                    key={o.label}
                    type="button"
                    onClick={() => setResult(o.v)}
                    className={"btn btn-sm " + (result === o.v ? "btn-primary" : "btn-ghost")}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn btn-primary btn-sm" onClick={saveMeta}>Save</button>
                <button className="btn btn-sm btn-ghost" onClick={() => { setEditing(false); setMetaTitle(match.title || ""); setMetaTeam(match.team || ""); setMetaOpp(match.opponent || ""); }}>Cancel</button>
              </div>
            </div>
          ) : (
            <>
              <h1 className="page-title" style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                {metaTitle}
                {result && (
                  <span className={"badge " + (result === "win" ? "badge-excellent" : "badge-poor")} style={{ fontSize: 12 }}>
                    {result === "win" ? "WIN" : "LOSS"}
                  </span>
                )}
                <button onClick={() => setEditing(true)} className="iconbtn" style={{ width: 28, height: 28, fontSize: 12 }} aria-label="Edit match details" title="Edit title and teams">✎</button>
              </h1>
              <p className="page-sub">
                {metaTeam} vs {metaOpp}
                {match.score ? ` · ${match.score}` : ""}
                {match.recorded_at ? ` · ${match.recorded_at}` : ""}
              </p>
            </>
          )}
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
          {roster.length > 0 && (
            <select
              value={studentId ?? ""}
              onChange={(e) => assignStudent(e.target.value || null)}
              title="Assign this match to a student on your roster"
              style={{
                padding: "7px 10px",
                borderRadius: 8,
                border: "1px solid " + (studentId ? "var(--primary)" : "var(--border)"),
                background: "var(--surface)",
                color: "var(--text)",
                fontSize: 13,
                fontWeight: 600,
                maxWidth: 190,
              }}
            >
              <option value="">Assign to student…</option>
              {roster.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          )}
          <Link
            href={`/matches/${match.id}/vision`}
            className="btn btn-sm btn-primary"
            title="Watch this match back with AI player tracking, live stats and heatmaps"
          >
            ✦ Match Vision
          </Link>
          <button
            className={"btn btn-sm" + (shared ? " btn-primary" : "")}
            onClick={() => setShareOpen((o) => !o)}
            title="Create a public link to this match's AI summary"
          >
            {shared ? "🔗 Shared" : "🔗 Share link"}
          </button>
          <button
            className="btn btn-sm"
            onClick={downloadPdf}
            disabled={pdfBusy}
            title="Download a PDF coaching report (first is included; re-exports use 1 credit)"
          >
            {pdfBusy ? "Generating…" : "⬇ PDF report"}
          </button>
          <div style={{ position: "relative" }}>
            <button className="iconbtn" onClick={() => setMenuOpen((o) => !o)} aria-label="Match options" title="Options">⋯</button>
            {menuOpen && (
              <>
                <div onClick={() => setMenuOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 30 }} />
                <div className="menu">
                  <button className="menu-item" onClick={() => { setMenuOpen(false); deleteMatch(); }} disabled={deleting} style={{ color: "var(--poor)" }}>
                    <span aria-hidden="true">🗑</span> {deleting ? "Deleting…" : "Delete match"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <Link
        href={`/matches/${match.id}/vision`}
        className="card mv-entry"
        style={{
          marginTop: 12,
          display: "flex",
          alignItems: "center",
          gap: 14,
          padding: "14px 16px",
          borderColor: "rgba(163,230,53,0.45)",
          background: "linear-gradient(90deg, rgba(163,230,53,0.12), rgba(129,140,248,0.08))",
          textDecoration: "none",
          color: "inherit",
        }}
      >
        <span aria-hidden="true" style={{ fontSize: 22, lineHeight: 1 }}>✦</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <strong style={{ display: "block", fontSize: 15 }}>Watch with Match Vision <span className="badge" style={{ fontSize: 10, marginLeft: 6, verticalAlign: "middle" }}>BETA</span></strong>
          <span className="muted" style={{ fontSize: 12.5 }}>AI player tracking, speed, distance, heatmaps and rally stats over your video.</span>
        </span>
        <span className="btn btn-sm btn-primary" style={{ flexShrink: 0 }}>Open →</span>
      </Link>

      {pdfError && (
        <div className="card" style={{ marginTop: 12, borderColor: "rgba(248,113,113,0.4)", display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
          <span style={{ fontSize: 13, color: "var(--poor)" }}>{pdfError}</span>
          <button className="iconbtn" onClick={() => setPdfError(null)} aria-label="Dismiss" style={{ width: 24, height: 24 }}>✕</button>
        </div>
      )}

      {shareOpen && (
        <div className="card" style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <strong style={{ fontSize: 14 }}>Public share link</strong>
            <button className="iconbtn" onClick={() => setShareOpen(false)} aria-label="Close" style={{ width: 24, height: 24 }}>✕</button>
          </div>
          <p className="muted" style={{ fontSize: 12.5, margin: 0, lineHeight: 1.5 }}>
            Anyone with the link can view this match&rsquo;s AI summary — ratings, skill breakdown and coach tip. Your video is never shared.
          </p>
          {!shot?.analysis ? (
            <p style={{ fontSize: 12.5, margin: 0, color: "var(--warn, #fbbf24)" }}>
              Run the AI shot breakdown first — that&rsquo;s what the shared page shows.
            </p>
          ) : shared && shareToken ? (
            <>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <input
                  readOnly
                  value={`${typeof window !== "undefined" ? window.location.origin : ""}/s/${shareToken}`}
                  onFocus={(e) => e.currentTarget.select()}
                  style={{ flex: 1, minWidth: 200, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 13 }}
                />
                <button className="btn btn-sm" onClick={copyShareUrl}>{shareCopied ? "Copied ✓" : "Copy"}</button>
                <a className="btn btn-sm btn-ghost" href={`/s/${shareToken}`} target="_blank" rel="noreferrer">Open ↗</a>
              </div>
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => toggleShare(false)}
                disabled={shareBusy}
                style={{ alignSelf: "flex-start", color: "var(--poor)" }}
              >
                {shareBusy ? "…" : "Stop sharing"}
              </button>
            </>
          ) : (
            <button
              className="btn btn-primary btn-sm"
              onClick={() => toggleShare(true)}
              disabled={shareBusy}
              style={{ alignSelf: "flex-start" }}
            >
              {shareBusy ? "Creating…" : "Create public link"}
            </button>
          )}
          {shareErr && <span style={{ fontSize: 12.5, color: "var(--poor)" }}>{shareErr}</span>}
        </div>
      )}


      <div style={{ maxWidth: 920, marginTop: 22 }}>
        {/* player */}
        <div className="card" style={{ padding: 14 }}>
          <div style={{ position: "relative", borderRadius: 12, overflow: "hidden", background: "#05080f", aspectRatio: "16 / 9" }}>
            {videoUrl ? (
              <video
                ref={videoRef}
                src={videoUrl}
                playsInline
                style={{ width: "100%", height: "100%", objectFit: "contain", background: "#000" }}
              />
            ) : (
              <div style={{ display: "grid", placeItems: "center", height: "100%", textAlign: "center", padding: 24 }}>
                <div>
                  <div style={{ fontSize: 40 }}>⚠️</div>
                  <div style={{ fontWeight: 700, marginTop: 8 }}>Video unavailable</div>
                  <div className="muted" style={{ fontSize: 13 }}>The file may still be uploading or was removed.</div>
                </div>
              </div>
            )}
            <canvas
              ref={canvasRef}
              width={640}
              height={360}
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerLeave={up}
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%", cursor: drawMode ? "crosshair" : "default", touchAction: "none", pointerEvents: drawMode ? "auto" : "none" }}
            />
            {corners.length > 0 && vdims && (
              <svg viewBox={`0 0 ${vdims.w} ${vdims.h}`} preserveAspectRatio="xMidYMid meet" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}>
                {corners.length === 4 && (
                  <polygon points={corners.map((c) => c.join(",")).join(" ")} fill="rgba(163,230,53,0.12)" stroke="var(--primary)" strokeWidth={Math.max(2, vdims.w / 400)} />
                )}
                {corners.map((c, i) => (
                  <g key={i}>
                    <circle cx={c[0]} cy={c[1]} r={Math.max(4, vdims.w / 130)} fill="var(--primary)" />
                    <text x={c[0]} y={c[1] - Math.max(8, vdims.w / 90)} fill="var(--primary)" fontSize={Math.max(12, vdims.w / 45)} textAnchor="middle" fontWeight="700">{i + 1}</text>
                  </g>
                ))}
              </svg>
            )}
            {calibrating && (
              <div onClick={handleCalibClick} style={{ position: "absolute", inset: 0, cursor: "crosshair", background: "rgba(0,0,0,0.2)" }}>
                <div style={{ position: "absolute", top: 12, left: "50%", transform: "translateX(-50%)", background: "rgba(0,0,0,0.75)", padding: "6px 14px", borderRadius: 8, fontSize: 13, fontWeight: 700 }}>
                  Click corner {corners.length + 1}/4 · {["top-left", "top-right", "bottom-right", "bottom-left"][corners.length] || ""}
                </div>
              </div>
            )}
            <div style={{ position: "absolute", top: 12, left: 12, background: "rgba(0,0,0,0.5)", padding: "5px 11px", borderRadius: 8, fontSize: 12.5, fontWeight: 700 }}>
              {fmt(time)} <span className="dim">/ {fmt(duration)}</span>
            </div>
            {drawMode && (
              <div style={{ position: "absolute", top: 12, right: 12, background: "rgba(163,230,53,0.2)", color: "var(--primary)", padding: "5px 11px", borderRadius: 8, fontSize: 12, fontWeight: 700 }}>✎ Draw</div>
            )}
          </div>

          {/* timeline — scrubber with AI action ticks + bookmark markers */}
          <div style={{ marginTop: 16 }}>
            <div
              style={{ position: "relative", height: 18, display: "flex", alignItems: "center", cursor: "pointer", touchAction: "none" }}
              onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); scrubAt(e); }}
              onPointerMove={(e) => { if (e.buttons === 1) scrubAt(e); }}
            >
              {analysis?.detections?.map((d, i) => (
                <span key={i} style={{ position: "absolute", top: 5, left: `${duration ? (d.timestamp / duration) * 100 : 0}%`, width: 2, height: 8, background: "var(--text-dim)", opacity: 0.5, pointerEvents: "none" }} />
              ))}
              <div style={{ position: "absolute", left: 0, right: 0, height: 6, borderRadius: 999, background: "var(--bg)" }}>
                <div style={{ height: "100%", borderRadius: 999, width: `${duration ? (time / duration) * 100 : 0}%`, background: "linear-gradient(90deg,var(--primary-dim),var(--primary))" }} />
              </div>
              <span style={{ position: "absolute", left: `${duration ? (time / duration) * 100 : 0}%`, width: 13, height: 13, borderRadius: "50%", background: "var(--primary)", transform: "translateX(-50%)", boxShadow: "0 0 0 3px rgba(163,230,53,0.2)", pointerEvents: "none" }} />
              {bookmarks.map((b) => (
                <span key={b.id} title={b.label || ""} onClick={(e) => { e.stopPropagation(); seek(b.t); }} style={{ position: "absolute", top: -11, left: `${duration ? (b.t / duration) * 100 : 0}%`, transform: "translateX(-50%)", color: "var(--primary)", fontSize: 13, cursor: "pointer" }}>★</span>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 7, gap: 10 }}>
              <span className="dim" style={{ fontSize: 11.5, fontFamily: "monospace" }}>{fmt(time)} / {fmt(duration)}</span>
              <span className="dim" style={{ fontSize: 11 }}>{analysis ? `${analysis.detections.length} ball detections` : "space play · ←/→ seek · , . frame-step"}</span>
            </div>
          </div>

          {/* controls — playback (left) split from tools (right) */}
          <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap", alignItems: "center" }}>
            <button className="iconbtn" onClick={togglePlay} title={isPlaying ? "Pause" : "Play"} aria-label={isPlaying ? "Pause" : "Play"}>{isPlaying ? "❚❚" : "▶"}</button>
            <button className="iconbtn" onClick={() => seek(Math.max(0, time - 5))} title="Back 5 seconds" aria-label="Back 5 seconds" style={{ width: "auto", padding: "0 10px", fontSize: 12 }}>«5s</button>
            <button className="iconbtn" onClick={() => seek(Math.min(duration, time + 5))} title="Forward 5 seconds" aria-label="Forward 5 seconds" style={{ width: "auto", padding: "0 10px", fontSize: 12 }}>5s»</button>
            <span style={{ flex: 1 }} />
            <button className={"iconbtn" + (drawMode ? " on" : "")} onClick={() => setDrawMode((d) => !d)} title="Draw on the frame" aria-label="Draw on the frame">✎</button>
            {drawMode && <button className="iconbtn" onClick={clearDraw} title="Clear drawing" aria-label="Clear drawing">⌫</button>}
            <button className="iconbtn" onClick={addBookmark} title="Bookmark this moment" aria-label="Bookmark this moment">★</button>
            <button
              className={"btn btn-sm" + (calibrating ? " btn-indigo" : "")}
              onClick={calibrating ? () => setCalibrating(false) : startCalibration}
              title="Mark the 4 court corners so in/out is accurate"
            >
              {calibrating ? "Cancel" : corners.length === 4 ? "⊹ Recalibrate" : "⊹ Calibrate court"}
            </button>
          </div>
          {corners.length === 4 && (
            <div className="dim" style={{ fontSize: 12, marginTop: 8 }}>
              ✓ Court calibrated — re-run ball detection for accurate in/out.
            </div>
          )}
        </div>
      </div>

      {!analysis && !shot && !track && (
        <div className="card" style={{ marginTop: 18, borderColor: "rgba(163,230,53,0.3)", display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontWeight: 700 }}>🎾 Get started</div>
            <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>Run the AI tools in the tabs below to get your coaching read, ball map and shot insights.</div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <span className="chip" onClick={() => setActiveTab("insights")} style={{ cursor: "pointer" }}>1 · Analyze shots</span>
            <span className="chip" onClick={() => setActiveTab("trajectories")} style={{ cursor: "pointer" }}>2 · Map the ball</span>
          </div>
        </div>
      )}

      <div className="tabs" style={{ marginTop: 18, display: "inline-flex", flexWrap: "wrap" }}>
        {([["coach", "🎓 AI Coach"], ["insights", "Insights"], ["shots", "Shots"], ["trajectories", "Trajectories"], ["rallies", "Rallies"], ["players", "Players"], ["bookmarks", "Bookmarks"]] as const).map(([k, label]) => (
          <button key={k} className={"tab" + (activeTab === k ? " active" : "")} onClick={() => setActiveTab(k)}>{label}</button>
        ))}
      </div>

      <div style={{ marginTop: 14 }}>
        {activeTab === "coach" && (
          <CoachChat
            matchId={match.id}
            hasAnalysis={!!shot?.analysis}
            alreadyUsed={!!runsUsed.coach}
            onUsed={() => { markRunUsed("coach"); }}
          />
        )}
        {activeTab === "bookmarks" && (
          <div className="card">
            <div className="section-title" style={{ marginBottom: 4 }}>Bookmarks</div>
            <div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>Saved moments — click to jump.</div>
            {bookmarks.length === 0 ? (
              <div className="dim" style={{ fontSize: 13 }}>No bookmarks yet — tap ★ during a rally to mark the moment.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {bookmarks.map((b) => (
                  <div key={b.id} style={{ display: "flex", alignItems: "center", gap: 10, border: "1px solid var(--border)", borderRadius: 9, padding: "8px 10px" }}>
                    <button onClick={() => seek(b.t)} style={{ background: "none", border: "none", color: "var(--primary)", cursor: "pointer", fontWeight: 700, fontSize: 13 }}>{fmt(b.t)}</button>
                    <span style={{ flex: 1, fontSize: 13 }}>{b.label}</span>
                    <button onClick={() => removeBookmark(b.id)} className="dim" style={{ background: "none", border: "none", cursor: "pointer", fontSize: 13 }}>✕</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {activeTab === "shots" && (
          <div className="card" style={{ borderColor: "rgba(163,230,53,0.35)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div className="section-title">Ball detection</div>
              <span className="badge badge-average" style={{ fontSize: 11 }}>beta</span>
            </div>
            <p className="muted" style={{ fontSize: 13, lineHeight: 1.5, marginTop: 4 }}>
              Finds and maps every ball position on the court using AI. First run included — re-runs use 1 credit.
            </p>
            <button
              className="btn btn-primary btn-sm"
              style={{ marginTop: 12, opacity: analyzing || !videoUrl ? 0.6 : 1 }}
              onClick={runAnalysis}
              disabled={analyzing || !videoUrl}
            >
              {analyzing ? "Analyzing… (up to a minute)" : analysis ? "↻ Re-analyze" : "▶ Analyze ball positions"}
            </button>

            {analysisError && (
              <div style={{ marginTop: 10, fontSize: 12.5, color: "var(--poor)" }}>{analysisError}</div>
            )}

            {analysis && (() => {
              const calibd = analysis.detections.some((d) => d.inOut === "in" || d.inOut === "out");
              // Keep only plausible on/near-court detections — airborne parallax and
              // false positives otherwise pin to the plot edges and read as "out".
              const dets = calibd
                ? analysis.detections.filter((d) => isPlausibleBall(d))
                : analysis.detections.filter((d) => (d.confidence ?? 1) >= 0.2);
              const inN = dets.filter((d) => d.inOut === "in").length;
              const outN = dets.filter((d) => d.inOut === "out").length;
              return (
                <div style={{ marginTop: 14 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <Metric label="Balls tracked" value={String(analysis.detectionsFound)} />
                    {calibd
                      ? <Metric label="Mapped on court" value={String(dets.length)} />
                      : <Metric label="Video length" value={`${analysis.duration.toFixed(1)}s`} />}
                  </div>
                  {calibd && (
                    <div style={{ display: "flex", gap: 18, marginTop: 12, fontSize: 13, alignItems: "center" }}>
                      <span style={{ display: "flex", alignItems: "center", gap: 7 }}><span style={{ width: 11, height: 11, borderRadius: "50%", background: "var(--excellent)" }} /><b style={{ color: "var(--excellent)" }}>{inN}</b> in</span>
                      <span style={{ display: "flex", alignItems: "center", gap: 7 }}><span style={{ width: 11, height: 11, borderRadius: "50%", background: "var(--poor)" }} /><b style={{ color: "var(--poor)" }}>{outN}</b> out</span>
                    </div>
                  )}
                  <div className="dim" style={{ fontSize: 11.5, margin: "12px 0 6px" }}>
                    Where the ball was detected on the court
                  </div>
                  <CourtScatter detections={dets} />
                  <p className="dim" style={{ fontSize: 11, marginTop: 8, lineHeight: 1.5 }}>
                    {calibd
                      ? `${analysis.detectionsFound - dets.length} airborne/off-court detections filtered out. Approximate read — see the Trajectories tab for per-rally in/out.`
                      : "Tip: use “⊹ Calibrate court”, then re-analyze for accurate in/out."}
                  </p>
                  <details style={{ marginTop: 10 }}>
                    <summary style={{ cursor: "pointer", fontSize: 12, color: "var(--text-dim)", fontWeight: 600 }}>Detection details</summary>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
                      <Metric label="Video length" value={`${analysis.duration.toFixed(1)}s`} />
                      <Metric label="Frames scanned" value={String(analysis.totalFrames)} />
                      <Metric label="Source FPS" value={analysis.fps.toFixed(0)} />
                    </div>
                  </details>
                </div>
              );
            })()}
          </div>
        )}
        {activeTab === "insights" && (
          <div className="card" style={{ borderColor: "rgba(129,140,248,0.4)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div className="section-title">AI Shot Breakdown</div>
            <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
              Gemini reviews keyframes from your match and returns a coaching read. First run included — re-runs use 1 credit.
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <span className="badge badge-average" style={{ fontSize: 11 }}>beta</span>
            <button
              className="btn btn-indigo btn-sm"
              onClick={runShotAnalysis}
              disabled={shotBusy || !videoUrl}
              style={{ opacity: shotBusy || !videoUrl ? 0.6 : 1 }}
            >
              {shotBusy ? "Analyzing… (up to a minute)" : shot ? "↻ Re-run" : "✦ Run AI shot breakdown"}
            </button>
          </div>
        </div>

        {shotError && <div style={{ marginTop: 10, fontSize: 13, color: "var(--poor)" }}>{shotError}</div>}

        {shot?.analysis && (
          <div style={{ marginTop: 16 }}>
            <p style={{ fontSize: 14.5, lineHeight: 1.6 }}>{shot.analysis.summary}</p>

            {(shot.analysis.kitchenControl != null || shot.analysis.positioning) && (
              <div className="grid" style={{ gridTemplateColumns: shot.analysis.kitchenControl != null ? "200px 1fr" : "1fr", gap: 16, marginTop: 14, alignItems: "center" }}>
                {shot.analysis.kitchenControl != null && (
                  <div>
                    <div className="dim" style={{ fontSize: 12, marginBottom: 4 }}>Kitchen (NVZ) control</div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <div className="progress" style={{ flex: 1 }}>
                        <div className="progress-bar" style={{ width: `${Math.min(100, Math.max(0, shot.analysis.kitchenControl))}%` }} />
                      </div>
                      <b style={{ fontSize: 14 }}>{shot.analysis.kitchenControl}%</b>
                    </div>
                  </div>
                )}
                {shot.analysis.positioning && (
                  <div className="muted" style={{ fontSize: 13.5, lineHeight: 1.5 }}>{shot.analysis.positioning}</div>
                )}
              </div>
            )}

            {shot.analysis.shotTypes && shot.analysis.shotTypes.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <div className="dim" style={{ fontSize: 12, marginBottom: 8, textTransform: "uppercase", letterSpacing: 0.5 }}>Shot mix</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {shot.analysis.shotTypes.map((s, i) => (
                    <span key={i} className="chip" style={{ borderColor: emphasisColor(s.emphasis) }}>
                      {s.type}
                      <span style={{ color: emphasisColor(s.emphasis), fontWeight: 700, marginLeft: 5 }}>{s.emphasis}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", marginTop: 16, gap: 18 }}>
              <div>
                <div className="dim" style={{ fontSize: 12, marginBottom: 8, textTransform: "uppercase", letterSpacing: 0.5 }}>Skill read · DUPR scale (AI est.)</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                  {shot.analysis.ratings &&
                    Object.entries(shot.analysis.ratings).map(([k, v]) => (
                      <div key={k}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 4 }}>
                          <span style={{ textTransform: "capitalize" }}>{k}</span>
                          <b>{Number(v).toFixed(1)}</b>
                        </div>
                        <div className="progress">
                          <div className="progress-bar" style={{ width: `${(Number(v) / 8) * 100}%`, background: "linear-gradient(90deg,var(--indigo-dim),var(--indigo))" }} />
                        </div>
                      </div>
                    ))}
                </div>
              </div>
              <div>
                <div className="dim" style={{ fontSize: 12, marginBottom: 8, textTransform: "uppercase", letterSpacing: 0.5 }}>Shots observed</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {(shot.analysis.shotsObserved || []).map((s, i) => (
                    <div key={i} style={{ border: "1px solid var(--border)", borderRadius: 9, padding: "8px 10px" }}>
                      <span className="chip" style={{ padding: "2px 9px", fontSize: 12 }}>{s.type}</span>
                      <span className="muted" style={{ fontSize: 12.5, marginLeft: 8 }}>{s.note}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", marginTop: 16, gap: 18 }}>
              <div>
                <div className="dim" style={{ fontSize: 12, marginBottom: 6, textTransform: "uppercase", letterSpacing: 0.5, color: "var(--excellent)" }}>Strengths</div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.6 }}>
                  {(shot.analysis.strengths || []).map((s, i) => <li key={i}>{s}</li>)}
                </ul>
              </div>
              <div>
                <div className="dim" style={{ fontSize: 12, marginBottom: 6, textTransform: "uppercase", letterSpacing: 0.5, color: "var(--average)" }}>Work on</div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.6 }}>
                  {(shot.analysis.improvements || []).map((s, i) => <li key={i}>{s}</li>)}
                </ul>
              </div>
            </div>

            {shot.analysis.coachTip && (
              <div style={{ marginTop: 16, background: "rgba(129,140,248,0.1)", border: "1px solid rgba(129,140,248,0.3)", borderRadius: 10, padding: "12px 14px" }}>
                <span style={{ fontWeight: 700, color: "var(--indigo)" }}>Coach tip · </span>
                <span style={{ fontSize: 14 }}>{shot.analysis.coachTip}</span>
              </div>
            )}

            <p className="dim" style={{ fontSize: 11, marginTop: 12 }}>
              {shot.model} · {shot.framesAnalyzed} keyframes · AI estimate from sparse frames, not exact stats.
            </p>
          </div>
        )}
          </div>
        )}
        {activeTab === "trajectories" && (
          <div className="card" style={{ borderColor: "rgba(163,230,53,0.35)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div className="section-title">Ball Trajectories (3D)</div>
            <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
              Ball positions mapped onto the court — a quick 20-second window, or the
              entire match (≈1–2 min). The first run is included — re-runs use 1 credit; result is saved.
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span className="badge badge-average" style={{ fontSize: 11 }}>beta</span>
            <button className="btn btn-sm" onClick={() => runTracking(false)} disabled={tracking || !videoUrl} style={{ opacity: tracking || !videoUrl ? 0.6 : 1 }}>
              {tracking ? "Tracking…" : `▶ Track 20s from ${fmt(time)}`}
            </button>
            <button className="btn btn-primary btn-sm" onClick={() => runTracking(true)} disabled={tracking || !videoUrl} style={{ opacity: tracking || !videoUrl ? 0.6 : 1 }}>
              {tracking ? "Tracking…" : "▶ Track full video"}
            </button>
            {pushSupported() && (
              <button className="btn btn-sm" title="Get a notification when a full-match analysis finishes" onClick={async () => { if (!pushOn) setPushOn(await enablePush(supabase)); }}>
                {pushOn ? "🔔 Alerts on" : "🔔 Notify me"}
              </button>
            )}
          </div>
        </div>

        {tracking && (
          <div className="muted" style={{ marginTop: 10, fontSize: 13 }}>
            <span className="ball-spin" style={{ marginRight: 8 }} />
            Tracking… a full match can take ~1–2 minutes — you can keep using the page.
          </div>
        )}
        {trackError && <div style={{ marginTop: 10, fontSize: 13, color: "var(--poor)" }}>{trackError}</div>}

        {track && (
          <div style={{ marginTop: 14 }}>
            <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
              <div className="tabs">
                {(["3d", "top", "side"] as const).map((v) => (
                  <button key={v} className={"tab" + (trackView === v ? " active" : "")} onClick={() => setTrackView(v)}>
                    {v === "3d" ? "3D" : v === "top" ? "Top" : "Side"}
                  </button>
                ))}
              </div>
              <span className="muted" style={{ fontSize: 13 }}>
                {track.trajectories.length} {track.fullVideo ? "rallies" : "shots"} · {track.pointsDetected} points
                {track.calibrated && (
                  <>
                    {" · "}
                    <b style={{ color: "var(--excellent)" }}>{track.trajectories.filter((t) => t.inOut === "in").length} in</b>
                    {" / "}
                    <b style={{ color: "var(--poor)" }}>{track.trajectories.filter((t) => t.inOut === "out").length} out</b>
                  </>
                )}
              </span>
            </div>
            <TrajectoryMap3D trajectories={track.trajectories} view={trackView} />
            <div style={{ display: "flex", gap: 18, marginTop: 10, fontSize: 12, flexWrap: "wrap" }}>
              <span style={{ display: "flex", alignItems: "center", gap: 7 }}><span style={{ width: 11, height: 11, borderRadius: "50%", background: "var(--excellent)" }} /><span className="muted">landed in</span></span>
              <span style={{ display: "flex", alignItems: "center", gap: 7 }}><span style={{ width: 11, height: 11, borderRadius: "50%", background: "var(--poor)" }} /><span className="muted">landed out</span></span>
              <span style={{ display: "flex", alignItems: "center", gap: 7 }}><span style={{ width: 11, height: 11, borderRadius: "50%", background: "#94a3b8" }} /><span className="muted">not calibrated</span></span>
            </div>
            <p className="dim" style={{ fontSize: 11, marginTop: 8, lineHeight: 1.5 }}>
              Detector: <b>{track.detector === "local" ? "PickleVision v1 (AI)" : track.detector === "roboflow" ? "trained AI model" : "basic (colour)"}</b>.{" "}
              Each <b>dot</b> is roughly where a rally&apos;s ball was most on-court (its in/out landing); faint lines trace ball flight.{" "}
              {track.calibrated
                ? "At this detection rate it's an approximate read, not a line judge."
                : "Calibrate the court for in/out."}
            </p>
          </div>
        )}
          </div>
        )}

        {activeTab === "players" && (
          <div className="card" style={{ borderColor: "rgba(163,230,53,0.35)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <div>
                <div className="section-title">Player court coverage</div>
                <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                  Where players moved on the court, from AI person detection. Needs court calibration (~1–2 min). First run included — re-runs use 1 credit; result is saved.
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <span className="badge badge-average" style={{ fontSize: 11 }}>beta</span>
                <button className="btn btn-primary btn-sm" onClick={runPlayers} disabled={playersBusy || !videoUrl} style={{ opacity: playersBusy || !videoUrl ? 0.6 : 1 }}>
                  {playersBusy ? "Tracking players…" : players ? "↻ Re-run" : "▶ Track players"}
                </button>
              </div>
            </div>
            {playersBusy && (
              <div className="muted" style={{ marginTop: 10, fontSize: 13 }}>
                <span className="ball-spin" style={{ marginRight: 8 }} />
                Detecting and mapping players… this can take ~1–2 minutes.
              </div>
            )}
            {playersErr && <div style={{ marginTop: 10, fontSize: 13, color: "var(--poor)" }}>{playersErr}</div>}
            {players && (
              <div style={{ marginTop: 14 }}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginBottom: 12 }}>
                  <Metric label="Player positions" value={String(players.detections)} />
                  <Metric label="Near side · at net" value={`${players.near.netPct}%`} />
                  <Metric label="Far side · at net" value={`${players.far.netPct}%`} />
                </div>
                <div className="dim" style={{ fontSize: 11.5, margin: "4px 0 6px" }}>Court coverage — where players spent time</div>
                <CourtCoverage grid={players.grid} gw={players.gw} gh={players.gh} />
                <p className="dim" style={{ fontSize: 11, marginTop: 8, lineHeight: 1.5 }}>
                  Brighter = more time there. &quot;At net&quot; = share of a side&apos;s positions inside the kitchen (NVZ). Near/far is inferred from on-screen size. Per-individual tracking (distance, speed) is a later step.
                </p>
              </div>
            )}
            {!players && !playersBusy && (
              <div className="muted" style={{ marginTop: 12, fontSize: 13 }}>
                {corners.length === 4
                  ? "Tap “Track players” to map court coverage."
                  : "Calibrate the court first (the ⊹ Calibrate button on the video), then track players."}
              </div>
            )}
          </div>
        )}

        {activeTab === "players" && (
          <div className="card" style={{ borderColor: "rgba(163,230,53,0.35)", marginTop: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <div>
                <div className="section-title">Player ratings</div>
                <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                  Each player broken out by court position — with an AI-suggested rating you can adjust, a coaching note and estimated unforced errors. Needs court calibration. First run included — re-runs use 1 credit; result is saved.
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <span className="badge badge-average" style={{ fontSize: 11 }}>beta</span>
                <button className="btn btn-primary btn-sm" onClick={runPlayerBreakdown} disabled={prBusy || !videoUrl} style={{ opacity: prBusy || !videoUrl ? 0.6 : 1 }}>
                  {prBusy ? "Analysing players…" : playerBreakdown ? "↻ Re-run" : "▶ Rate players"}
                </button>
              </div>
            </div>
            {prBusy && (
              <div className="muted" style={{ marginTop: 10, fontSize: 13 }}>
                <span className="ball-spin" style={{ marginRight: 8 }} />
                Tracking each player and building their ratings… this runs in the background and can take a few minutes on a long video — keep this tab open and we&apos;ll update it when it&apos;s ready.
              </div>
            )}
            {prErr && <div style={{ marginTop: 10, fontSize: 13, color: "var(--poor)" }}>{prErr}</div>}
            {playerBreakdown && playerBreakdown.length > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12, marginTop: 14 }}>
                {playerBreakdown.map((p) => (
                  <div key={p.slot} style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 14 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <input
                          defaultValue={p.name || ""}
                          placeholder={`${p.side === "near" ? "Near" : "Far"} · ${p.lr}`}
                          onBlur={(e) => { const v = e.target.value.trim(); if (v !== (p.name || "")) savePlayerName(p.slot, v); }}
                          style={{ width: "100%", background: "transparent", border: "none", borderBottom: "1px dashed var(--border)", color: "var(--text)", fontSize: 15, fontWeight: 700, padding: "2px 0" }}
                        />
                        <div className="dim" style={{ fontSize: 11, marginTop: 3 }}>
                          {p.side === "near" ? "Near side" : "Far side"} · {p.lr}{p.appearance ? ` · ${p.appearance}` : ""}
                        </div>
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <input
                          type="number" step={0.1} min={2} max={8}
                          defaultValue={playerRatings[p.slot] ?? (p.rating ?? "")}
                          onBlur={(e) => savePlayerRating(p.slot, e.target.value === "" ? null : parseFloat(e.target.value))}
                          title="Your rating — overrides the AI suggestion"
                          style={{ width: 66, textAlign: "right", fontSize: 24, fontWeight: 800, lineHeight: 1, color: "var(--accent, #a3e635)", background: "transparent", border: "none", borderBottom: "1px dashed var(--border)", padding: "0 2px" }}
                        />
                        <div className="dim" style={{ fontSize: 9, letterSpacing: 0.3, marginTop: 2 }}>
                          YOUR RATING{typeof p.rating === "number" ? ` · ai ${p.rating}` : ""}
                        </div>
                      </div>
                    </div>

                    <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 5 }}>
                      {([["serve", "Serve"], ["return", "Return"], ["offense", "Offense"], ["defense", "Defense"], ["consistency", "Consist."]] as const).map(([k, lbl]) => {
                        const v = shownSkill(p, k);
                        const pct = typeof v === "number" ? Math.max(0, Math.min(100, ((v - 2) / 6) * 100)) : 0;
                        return (
                          <div key={k} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11 }}>
                            <span className="dim" style={{ width: 54 }}>{lbl}</span>
                            <span style={{ flex: 1, height: 5, background: "var(--border)", borderRadius: 3, overflow: "hidden" }}>
                              <span style={{ display: "block", width: `${pct}%`, height: "100%", background: "var(--accent, #a3e635)" }} />
                            </span>
                            <span style={{ width: 22, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{typeof v === "number" ? v.toFixed(1) : "—"}</span>
                          </div>
                        );
                      })}
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6, marginTop: 12 }}>
                      <div style={{ textAlign: "center" }}><div style={{ fontSize: 15, fontWeight: 700 }}>{p.netPct}%</div><div className="dim" style={{ fontSize: 9.5 }}>AT NET</div></div>
                      <div style={{ textAlign: "center" }}><div style={{ fontSize: 15, fontWeight: 700 }}>{p.movementFt}<span style={{ fontSize: 10 }}>ft</span></div><div className="dim" style={{ fontSize: 9.5 }}>MOVEMENT</div></div>
                      <div style={{ textAlign: "center" }}><div style={{ fontSize: 15, fontWeight: 700, color: "var(--poor)" }}>{p.unforcedErrors?.estimate ?? "—"}</div><div className="dim" style={{ fontSize: 9.5 }}>UNFORCED*</div></div>
                    </div>

                    <div style={{ marginTop: 12 }}>
                      <div className="dim" style={{ fontSize: 10, marginBottom: 4 }}>Court coverage</div>
                      <CourtCoverage grid={p.coverage.grid} gw={p.coverage.gw} gh={p.coverage.gh} />
                    </div>

                    {p.strengths?.length > 0 && (
                      <div style={{ marginTop: 12 }}>
                        <div className="dim" style={{ fontSize: 10, marginBottom: 3, color: "var(--excellent)" }}>STRENGTHS</div>
                        <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, lineHeight: 1.5 }}>{p.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul>
                      </div>
                    )}
                    {p.improvements?.length > 0 && (
                      <div style={{ marginTop: 8 }}>
                        <div className="dim" style={{ fontSize: 10, marginBottom: 3, color: "var(--average)" }}>WORK ON</div>
                        <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, lineHeight: 1.5 }}>{p.improvements.map((s, i) => <li key={i}>{s}</li>)}</ul>
                      </div>
                    )}

                    {p.coachNote && (
                      <div style={{ marginTop: 12, fontSize: 12, lineHeight: 1.5, padding: "8px 10px", background: "rgba(163,230,53,0.08)", borderRadius: 8, borderLeft: "3px solid var(--accent, #a3e635)" }}>
                        <b>Coach note:</b> {p.coachNote}
                      </div>
                    )}
                    {p.unforcedErrors?.notes?.length > 0 && (
                      <div className="dim" style={{ marginTop: 8, fontSize: 11, lineHeight: 1.5 }}>
                        Unforced errors: {p.unforcedErrors.notes.join("; ")}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            {playerBreakdown && (
              <p className="dim" style={{ fontSize: 11, marginTop: 12, lineHeight: 1.5 }}>
                Players are split by court position (near/far side, left/right) — reliable for side, approximate when players switch sides. <b>The rating is yours to set</b> — the AI number is only a starting suggestion; tap it to change it (it saves and won&apos;t be overwritten when you re-run). Coaching notes and *unforced errors are AI estimates from sparse frames. Type a name on any card to save it.
              </p>
            )}
            {!playerBreakdown && !prBusy && (
              <div className="muted" style={{ marginTop: 12, fontSize: 13 }}>
                {corners.length === 4
                  ? "Tap “Rate players” to break the match out player-by-player."
                  : "Calibrate the court first (the ⊹ Calibrate button on the video), then rate players."}
              </div>
            )}
          </div>
        )}

        {activeTab === "rallies" && (
          <div className="card">
            <div className="section-title">Rallies &amp; highlights</div>
            <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
              Auto-detected from your full-match ball tracking — jump straight to the action and skip dead time.
            </div>
            {!(track && track.fullVideo) ? (
              <div style={{ marginTop: 14 }}>
                <div className="dim" style={{ fontSize: 13, marginBottom: 10 }}>
                  Run <b>Track full video</b> first (in the Trajectories tab) — rallies are detected from the full-match ball map.
                </div>
                <button className="btn btn-primary btn-sm" disabled={tracking || !videoUrl} onClick={() => { setActiveTab("trajectories"); runTracking(true); }}>
                  {tracking ? "Tracking…" : "▶ Track full video"}
                </button>
              </div>
            ) : (() => {
              const ra = analyzeRallies(track);
              return (
                <div style={{ marginTop: 14 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0,1fr))", gap: 8 }}>
                    <Metric label="Rallies" value={String(ra.count)} />
                    <Metric label="Longest" value={`${ra.longest.toFixed(0)}s`} />
                    <Metric label="Avg length" value={`${ra.avgDuration.toFixed(1)}s`} />
                    <Metric label="Active play" value={`${Math.round(ra.activeSec)}s`} />
                  </div>

                  {/* Highlight reel — hands-free sequential playback */}
                  <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap", alignItems: "center" }}>
                    {reelActive ? (
                      <button className="btn btn-primary btn-sm" onClick={stopReel}>
                        ⏹ Stop reel · moment {reelIdx + 1}/{reelQueue.length}
                      </button>
                    ) : (
                      <>
                        <button
                          className="btn btn-primary btn-sm"
                          disabled={ra.highlightIdx.length === 0 || !videoUrl}
                          onClick={() => playReel(reelSegs(ra.highlightIdx.map((i) => ra.rallies[i])))}
                          title="Play the top moments back-to-back"
                        >
                          🎬 Play highlight reel
                        </button>
                        <button
                          className="btn btn-sm"
                          disabled={ra.rallies.length === 0 || !videoUrl}
                          onClick={() => playReel(reelSegs(ra.rallies))}
                          title="Play every rally, skipping the dead time"
                        >
                          ▶ Play all rallies
                        </button>
                        <button
                          className="btn btn-sm"
                          disabled={ra.highlightIdx.length === 0 || !videoUrl || reelDownloading}
                          onClick={() => downloadReel(reelSegs(ra.highlightIdx.map((i) => ra.rallies[i])))}
                          title="Download the top moments stitched into one .mp4"
                        >
                          {reelDownloading ? "Building reel…" : "⬇ Download reel"}
                        </button>
                        <button
                          className="btn btn-sm"
                          disabled={ra.highlightIdx.length === 0 || !videoUrl || reelSharing}
                          onClick={() => shareReel(reelSegs(ra.highlightIdx.map((i) => ra.rallies[i])))}
                          title="Create a shareable link to the highlight clip"
                        >
                          {reelSharing ? "Creating link…" : "🔗 Share reel"}
                        </button>
                      </>
                    )}
                  </div>
                  {reelShareUrl ? (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 10 }}>
                      <input
                        readOnly
                        value={reelShareUrl}
                        onFocus={(e) => e.currentTarget.select()}
                        style={{ flex: 1, minWidth: 200, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 13 }}
                      />
                      <button
                        className="btn btn-sm"
                        onClick={() => {
                          navigator.clipboard
                            .writeText(reelShareUrl)
                            .then(() => {
                              setReelShareCopied(true);
                              setTimeout(() => setReelShareCopied(false), 2000);
                            })
                            .catch(() => {});
                        }}
                      >
                        {reelShareCopied ? "Copied ✓" : "Copy link"}
                      </button>
                      <a href={reelShareUrl} target="_blank" rel="noreferrer" className="btn btn-sm">Open</a>
                    </div>
                  ) : reelMsg ? (
                    <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>{reelMsg}</p>
                  ) : null}
                  {ra.highlightIdx.length > 0 && (
                    <>
                      <div className="dim" style={{ fontSize: 12, margin: "16px 0 8px", textTransform: "uppercase", letterSpacing: 0.5 }}>Highlights</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        {ra.highlightIdx.map((idx) => {
                          const r = ra.rallies[idx];
                          return (
                            <button key={idx} className="btn btn-sm" onClick={() => seek(r.start)} style={{ borderColor: "var(--primary)" }}>
                              ▶ Rally {idx + 1} · {r.duration.toFixed(0)}s · ~{r.shots} shots
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                  <div className="dim" style={{ fontSize: 12, margin: "16px 0 8px", textTransform: "uppercase", letterSpacing: 0.5 }}>All rallies</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 340, overflowY: "auto" }}>
                    {ra.rallies.map((r) => (
                      <div key={r.index} style={{ display: "flex", alignItems: "center", gap: 10, border: "1px solid var(--border)", borderRadius: 9, padding: "8px 10px" }}>
                        <button onClick={() => seek(r.start)} style={{ background: "none", border: "none", color: "var(--primary)", cursor: "pointer", fontWeight: 700, fontSize: 13 }}>▶ {fmt(r.start)}</button>
                        <span className="muted" style={{ flex: 1, fontSize: 13 }}>Rally {r.index + 1} · {r.duration.toFixed(0)}s · ~{r.shots} shots</span>
                        {r.inOut && <span className={"badge " + (r.inOut === "in" ? "badge-excellent" : "badge-poor")} style={{ fontSize: 10 }}>{r.inOut}</span>}
                      </div>
                    ))}
                  </div>
                  <p className="dim" style={{ fontSize: 11, marginTop: 10, lineHeight: 1.5 }}>
                    Rally boundaries &amp; shot counts are approximate (from ball tracking). ~{Math.round(ra.deadSec)}s of dead time detected between points.
                  </p>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* Off-screen report, captured to build the downloadable PDF. Client-only
          (after mount) to avoid SSR/locale hydration mismatches. */}
      {mounted && (
        <div ref={reportRef} aria-hidden="true" style={{ position: "fixed", left: -99999, top: 0, pointerEvents: "none" }}>
          <MatchReport match={match} shot={shot} analysis={analysis} players={players} track={track} rollup={rollup} />
        </div>
      )}
    </div>
  );
}

// Turn rallies into reel segments: chronological, with a short lead-in and a
// minimum ~3s so each moment is watchable.
function reelSegs(rallies: { start: number; end: number }[]): { start: number; end: number }[] {
  return rallies
    .map((r) => ({ start: Math.max(0, r.start - 0.5), end: Math.max(r.start + 3, r.end + 0.5) }))
    .sort((a, b) => a.start - b.start);
}

function emphasisColor(e: string): string {
  const v = (e || "").toLowerCase();
  if (v.startsWith("high")) return "var(--excellent)";
  if (v.startsWith("low")) return "var(--text-dim)";
  return "var(--average)";
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 9, padding: "8px 10px" }}>
      <div className="dim" style={{ fontSize: 11 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: "-0.5px" }}>{value}</div>
    </div>
  );
}

// Plots detected ball positions on a pickleball court (20ft wide x 44ft long).
// A margin around the court lets out-of-bounds points show outside the lines.
function CourtScatter({
  detections,
}: {
  detections: { courtX: number; courtY: number; confidence: number; inOut?: string | null }[];
}) {
  const w = 220;
  const h = 380;
  const m = 26; // margin around the court for out-of-bounds points
  const cw = w - m * 2;
  const ch = h - m * 2;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const x = (ft: number) => clamp(m + (ft / 20) * cw, 3, w - 3);
  const y = (ft: number) => clamp(m + (ft / 44) * ch, 3, h - 3);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" style={{ maxWidth: w }}>
      <rect x={m} y={m} width={cw} height={ch} fill="#16243f" stroke="rgba(255,255,255,0.5)" strokeWidth={2} />
      {/* net at mid-court */}
      <line x1={m} y1={h / 2} x2={w - m} y2={h / 2} stroke="#fff" strokeWidth={2} />
      {/* kitchen lines (7ft each side of net) */}
      <line x1={m} y1={y(15)} x2={w - m} y2={y(15)} stroke="rgba(255,255,255,0.45)" strokeDasharray="5 4" />
      <line x1={m} y1={y(29)} x2={w - m} y2={y(29)} stroke="rgba(255,255,255,0.45)" strokeDasharray="5 4" />
      {detections.map((d, i) => {
        const fill = d.inOut === "in" ? "var(--excellent)" : d.inOut === "out" ? "var(--poor)" : "var(--primary)";
        return <circle key={i} cx={x(d.courtX)} cy={y(d.courtY)} r={3} fill={fill} opacity={0.4 + d.confidence * 0.5} />;
      })}
      {detections.length === 0 && (
        <text x={w / 2} y={h / 2} textAnchor="middle" fontSize={11} fill="var(--text-dim)">No balls detected</text>
      )}
    </svg>
  );
}

// Top-down court heatmap of where players spent time (foot-position density).
function CourtCoverage({ grid, gw, gh }: { grid: number[][]; gw: number; gh: number }) {
  const w = 220;
  const h = 380;
  const m = 14;
  const cw = (w - m * 2) / gw;
  const ch = (h - m * 2) / gh;
  const span = h - m * 2;
  let max = 1;
  for (const row of grid) for (const v of row) if (v > max) max = v;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" style={{ maxWidth: w }}>
      <rect x={m} y={m} width={w - m * 2} height={span} fill="#0d1830" stroke="rgba(255,255,255,0.5)" strokeWidth={2} />
      {grid.map((row, gy) =>
        row.map((v, gx) =>
          v ? (
            <rect
              key={`${gx}-${gy}`}
              x={m + gx * cw}
              y={m + gy * ch}
              width={cw + 0.6}
              height={ch + 0.6}
              fill="var(--primary)"
              opacity={0.12 + 0.78 * (v / max)}
            />
          ) : null
        )
      )}
      <line x1={m} y1={h / 2} x2={w - m} y2={h / 2} stroke="#fff" strokeWidth={2} />
      <line x1={m} y1={m + (15 / 44) * span} x2={w - m} y2={m + (15 / 44) * span} stroke="rgba(255,255,255,0.4)" strokeDasharray="5 4" />
      <line x1={m} y1={m + (29 / 44) * span} x2={w - m} y2={m + (29 / 44) * span} stroke="rgba(255,255,255,0.4)" strokeDasharray="5 4" />
    </svg>
  );
}
