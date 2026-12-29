// Match Vision: AI broadcast-style playback for uploaded matches.
// The GPU worker (vision-worker/ in this repo) renders an overlay video and a
// timeline JSON; both are stored next to the match video under the owner's
// folder. This file holds the shared types and the maths the panels use.

export interface VisionPlayer {
  id: string; // A1, A2, B1, B2
  team: "A" | "B";
  slot: string; // near-left | near-right | far-left | far-right (at the start)
  name: string;
  photo?: string | null;
}
export interface VisionRally {
  n: number;
  start: number;
  end: number;
  shots: number;
  // "players" = found from how the players moved; the ball was lost, so the shot
  // count is incomplete. Older timelines don't have it.
  source?: "ball" | "players";
}
export interface VisionHit {
  t: number;
  p: string;
  type: string | null;
  rally?: number | null;
}
export interface VisionSeries {
  x: (number | null)[];
  y: (number | null)[];
  v: number[]; // km/h
  d: number[]; // metres, cumulative
  kitchen: number[]; // seconds at the kitchen line during rallies, cumulative
}
export interface VisionTimeline {
  version: number;
  estimated: boolean;
  video: { fps: number; width: number; height: number; duration: number };
  players: VisionPlayer[];
  rallies: VisionRally[];
  hits: VisionHit[];
  bounces: { t: number; x: number; y: number }[];
  shotTypes: string[];
  seriesHz: number;
  series: Record<string, VisionSeries>;
  intensity: Partial<Record<"A" | "B", number[]>>;
  score?: VisionAutoScore; // only when the worker could estimate the score
  // Stretches where the worker couldn't tell rally from break (ball lost while
  // players were active). Older timelines don't have it.
  unknown?: { start: number; end: number }[];
  meta: { worker: string; segModel: string; ballModel: string; seconds?: number; generatedAt?: string; ballCoverage?: number };
}

// Shot types the rally card names out loud. The others show as a plain "Shot",
// because a wrong name is worse than none. Set from hand-checked accuracy on the
// test clips (23 Dec, 0.5.3: Serve and Return ~81% right; Volley 68%; Drive,
// Lob, Dink, Overhead and Drop 10-44%). Widen it only when a type measures well.
export const NAMED_SHOT_TYPES = new Set<string>(["Serve", "Return"]);
export const SHOT_FLASH_S = 2.5; // how long the card shows a shot after it's hit

export function shotLabel(type: string | null | undefined): string {
  return type && NAMED_SHOT_TYPES.has(type) ? type : "Shot";
}

// Automatic score estimated by the worker from the video (who served next, how
// points ended). Missing on older timelines. When `shown` is false, `final` is
// null and `points` is empty, so nothing can be shown by mistake.
export interface VisionScorePoint {
  n: number;
  t: number; // serve time (s)
  end: number; // when the point ended (s): the running score changes here
  seen: boolean; // false = the rules say it was played, but the video didn't show it
  server: string; // A1 | A2 | B1 | B2
  serverNumber: 1 | 2;
  winner: "A" | "B";
  scored: boolean;
  score: { A: number; B: number }; // running score after this point
  confidence: number;
  sure: boolean;
}
export interface VisionAutoScore {
  version: number;
  estimated: boolean;
  shown: boolean;
  reason: "ok" | "camera_angle" | "low_confidence" | "too_few_points" | "not_doubles" | "no_ball" | "several_games" | "error" | string;
  confidence: number | null;
  cameraAngle: number | null;
  final: { A: number; B: number } | null;
  points: VisionScorePoint[];
  finished?: boolean; // true when the shown score ends a game (worker 0.6.3+)
}

// A game's last point can be timed just after the video stops, so the player never
// reaches it. Count any point ending in the final 1.5 s as done 1.5 s before the end.
export const LAST_POINT_LEAD_S = 1.5;

export function autoScoreAt(sc: VisionAutoScore, t: number, duration?: number): { last: VisionScorePoint | null; next: VisionScorePoint | null } {
  let last: VisionScorePoint | null = null;
  const cap = duration && duration > LAST_POINT_LEAD_S ? duration - LAST_POINT_LEAD_S : Infinity;
  for (const p of sc.points) {
    if (Math.max(p.t, Math.min(p.end, cap)) <= t) last = p;
    else return { last, next: p };
  }
  return { last, next: null };
}

export interface VisionJob {
  jobId: string;
  matchId: string;
  status: "queued" | "running" | "rendered" | "uploading" | "done" | "error";
  stage?: string | null;
  progress?: number | null;
  error?: string | null;
  uploadError?: string | null;
  needsUpload?: boolean;
  queuePosition?: number;
}

// Worker base URL. Defaults to the analysis service's address + /vision (the
// laptop tunnel publishes the worker there); NEXT_PUBLIC_VISION_URL overrides it
// once the worker moves to its own cloud host.
export function visionBase(): string | null {
  const own = (process.env.NEXT_PUBLIC_VISION_URL || "").trim().replace(/\/+$/, "");
  if (own) return own;
  const b = (process.env.NEXT_PUBLIC_RAILWAY_INFERENCE_URL || "").trim().replace(/\/+$/, "").replace(/\/infer$/, "");
  return b ? `${b}/vision` : null;
}

// Where the outputs live: next to the match video, in the owner's folder.
export function visionKeys(videoPath: string, matchId: string) {
  const owner = videoPath.split("/")[0];
  const dir = `${owner}/vision/${matchId}`;
  return { overlay: `${dir}/overlay.mp4`, timeline: `${dir}/timeline.json` };
}

export const STAGE_LABEL: Record<string, string> = {
  queued: "Waiting for the AI server",
  download: "Fetching your video",
  analyse: "Finding players and the ball",
  events: "Working out rallies, shots and stats",
  render: "Drawing the AI video",
  upload: "Saving to your match",
  done: "Ready",
};

export const TEAM_COLOR = { A: "#a3e635", B: "#818cf8" } as const;

// ----- panel maths -----

export function idxAt(tl: VisionTimeline, t: number): number {
  const n = tl.series[tl.players[0]?.id]?.v.length ?? 0;
  return Math.max(0, Math.min(n - 1, Math.floor(t * tl.seriesHz)));
}

// Breaks between points are usually 10-25 s. A longer gap with no rally means the
// AI most likely missed play there, so we don't claim "between points".
export const MAX_BREAK_S = 35;

export interface RallyState {
  inPlay: boolean;
  rally: VisionRally | null; // current, or the last one before t
  next: VisionRally | null;
  unsure: boolean; // not in a detected rally, and we can't say it's a break
}

export function rallyAt(tl: VisionTimeline, t: number): RallyState {
  let last: VisionRally | null = null;
  let next: VisionRally | null = null;
  for (const r of tl.rallies) {
    if (t >= r.start && t <= r.end) return { inPlay: true, rally: r, next: null, unsure: false };
    if (r.end < t) last = r;
    else {
      next = r;
      break;
    }
  }
  const from = last ? last.end : 0;
  const to = next ? next.start : tl.video.duration || t;
  const flagged = (tl.unknown || []).some((u) => t >= u.start && t <= u.end);
  const unsure = flagged || to - from > MAX_BREAK_S;
  return { inPlay: false, rally: last, next, unsure };
}

export interface Derived {
  // per player, cumulative arrays aligned to the series index
  topSpeed: Record<string, number[]>;
  hitTimes: Record<string, number[]>; // sorted
  hitTypes: Record<string, { t: number; type: string }[]>;
  rallySecs: number[]; // cumulative rally seconds per series index
}

export function derive(tl: VisionTimeline): Derived {
  const topSpeed: Record<string, number[]> = {};
  const hitTimes: Record<string, number[]> = {};
  const hitTypes: Record<string, { t: number; type: string }[]> = {};
  for (const p of tl.players) {
    const v = tl.series[p.id]?.v || [];
    let m = 0;
    topSpeed[p.id] = v.map((x) => (m = Math.max(m, x || 0)));
    hitTimes[p.id] = [];
    hitTypes[p.id] = [];
  }
  for (const h of tl.hits) {
    // Count only shots inside a point. Touches between points (fetching or passing
    // the ball back, warm-up) are not shots.
    if (!hitTimes[h.p] || h.rally == null) continue;
    hitTimes[h.p].push(h.t);
    if (h.type) hitTypes[h.p].push({ t: h.t, type: h.type });
  }
  const n = tl.series[tl.players[0]?.id]?.v.length ?? 0;
  const rallySecs: number[] = new Array(n).fill(0);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const t = i / tl.seriesHz;
    if (tl.rallies.some((r) => t >= r.start && t <= r.end)) acc += 1 / tl.seriesHz;
    rallySecs[i] = acc;
  }
  return { topSpeed, hitTimes, hitTypes, rallySecs };
}

export function countUpTo(sorted: number[], t: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function fmtClock(s: number): string {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const sec = s - m * 60;
  return `${String(m).padStart(2, "0")}:${sec.toFixed(1).padStart(4, "0")}`;
}

// Too little ball tracking to trust rallies and shots (measured: a video with the
// ball seen in <~15% of frames gave no usable rallies).
export const MIN_BALL_COVERAGE = 0.15;
export function ballDataOk(tl: VisionTimeline): boolean {
  const c = tl.meta?.ballCoverage;
  // No points found at all almost always means the ball model missed the ball,
  // so treat it as "not enough ball data" rather than showing zeros.
  if (!tl.rallies?.length) return false;
  return tl.meta?.ballModel !== "none" && (c == null || c >= MIN_BALL_COVERAGE);
}

// ---------- where the camera stood ----------
// Keep in step with MAX_ANGLE in vision-worker/mv/scoring.py: past this the worker hides the score.
export const MAX_SCORE_ANGLE = 20;

type P3 = [number, number, number];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * How far the court's centre line leans in the picture, in degrees (0 = filmed from straight
 * behind the baseline). Same measure as camera_angle() in the worker. Corners are the calibration
 * taps: top-left, top-right, bottom-right, bottom-left. Null when they don't form a court.
 */
export function courtLean(corners: number[][]): number | null {
  if (corners.length !== 4) return null;
  const [tl, tr, br, bl] = corners.map(([x, y]) => [x, y, 1] as P3);
  const top = cross(tl, tr);
  const bottom = cross(bl, br);
  const centre = cross(cross(tl, br), cross(tr, bl)); // the diagonals meet in the middle of the court
  const vanish = cross(cross(tl, bl), cross(tr, br)); // where the sidelines meet
  const mid = cross(centre, vanish); // the centre line runs through both
  const a = cross(mid, top);
  const b = cross(mid, bottom);
  const deg = Math.abs((Math.atan2(b[0] / b[2] - a[0] / a[2], b[1] / b[2] - a[1] / a[2]) * 180) / Math.PI);
  return Number.isFinite(deg) ? deg : null;
}
