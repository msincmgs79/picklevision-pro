// Tap-to-score for Match Vision. The person watching taps which team won each
// point; the score is replayed with the same rules engine the referee app uses,
// so side-outs, second server and games come out right.

import { FORMATS, replay, type MatchEvent, type MatchState, type Side } from "./competition/scoring";
import type { ScoringFormat } from "./competition/types";
import type { VisionRally } from "./vision";

export type PointCall = Side | "none"; // "none" = not a real point (skipped)

export interface VisionScore {
  version: 1;
  format: ScoringFormat;
  firstServer: Side;
  calls: Record<string, PointCall>; // rally number -> winner
}

export function emptyScore(firstServer: Side = "A"): VisionScore {
  return { version: 1, format: "sideout11", firstServer, calls: {} };
}

export function parseVisionScore(x: unknown): VisionScore | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const format = typeof o.format === "string" && o.format in FORMATS ? (o.format as ScoringFormat) : "sideout11";
  const firstServer: Side = o.firstServer === "B" ? "B" : "A";
  const calls: Record<string, PointCall> = {};
  if (o.calls && typeof o.calls === "object") {
    for (const [k, v] of Object.entries(o.calls as Record<string, unknown>)) {
      if (/^\d{1,5}$/.test(k) && (v === "A" || v === "B" || v === "none")) calls[k] = v;
    }
  }
  return { version: 1, format, firstServer, calls };
}

/** Score after every called point whose rally ended by time t. */
export function scoreAt(sc: VisionScore, rallies: VisionRally[], t: number): { state: MatchState; called: number; uncalled: number } {
  const events: MatchEvent[] = [];
  let uncalled = 0;
  for (const r of rallies) {
    if (r.end > t) break;
    const c = sc.calls[String(r.n)];
    if (c === "A" || c === "B") events.push({ seq: events.length + 1, at: r.end, type: "rally", winner: c });
    else if (!c) uncalled++;
  }
  return { state: replay(sc.format, events, sc.firstServer), called: events.length, uncalled };
}
