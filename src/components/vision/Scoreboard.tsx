"use client";

import { useEffect, useRef, useState } from "react";
import { FORMATS, scoreCall, type Side } from "../../lib/competition/scoring";
import type { ScoringFormat } from "../../lib/competition/types";
import { TEAM_COLOR, type VisionRally, type VisionTimeline } from "../../lib/vision";
import { emptyScore, parseVisionScore, scoreAt, type PointCall, type VisionScore } from "../../lib/visionScore";

// Real game score for Match Vision. The AI can't yet tell who won a point, so
// the viewer taps the winner after each point; the score, side-outs and server
// are worked out with the referee app's rules engine.
export function Scoreboard({ tl, matchId, t, rally, inPlay, onSeek }: { tl: VisionTimeline; matchId: string; t: number; rally: VisionRally | null; inPlay: boolean; onSeek: (t: number) => void }) {
  const [sc, setSc] = useState<VisionScore | null>(null);
  const [save, setSave] = useState<"idle" | "saving" | "saved" | "error" | "readonly">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const local = `pv-score-${matchId}`;

  useEffect(() => {
    let off = false;
    (async () => {
      let s: VisionScore | null = null;
      try {
        const res = await fetch(`/api/vision/${matchId}/score`, { cache: "no-store" });
        if (res.ok) s = parseVisionScore(await res.json());
      } catch {}
      if (!s) {
        try {
          s = parseVisionScore(JSON.parse(localStorage.getItem(local) || "null"));
        } catch {}
      }
      if (!s) {
        // First server: the team of the first shot the AI called a serve, else A.
        const first = tl.hits.find((h) => h.rally != null && h.type === "Serve");
        const team = first ? tl.players.find((p) => p.id === first.p)?.team : undefined;
        s = emptyScore(team === "B" ? "B" : "A");
      }
      if (!off) setSc(s);
    })();
    return () => {
      off = true;
    };
  }, [matchId, local, tl]);

  const update = (next: VisionScore) => {
    setSc(next);
    try {
      localStorage.setItem(local, JSON.stringify(next));
    } catch {}
    if (timer.current) clearTimeout(timer.current);
    setSave("saving");
    timer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/vision/${matchId}/score`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(next) });
        setSave(res.ok ? "saved" : res.status === 403 ? "readonly" : "error");
      } catch {
        setSave("error");
      }
    }, 600);
  };

  if (!sc || !tl.rallies.length) return null;

  // The point to call: the one in play, else the last one that has ended.
  const target = inPlay ? rally : [...tl.rallies].reverse().find((r) => r.end <= t) || null;
  const call = target ? sc.calls[String(target.n)] : undefined;
  const setCall = (c: PointCall) => {
    if (!target) return;
    const calls = { ...sc.calls };
    if (calls[String(target.n)] === c) delete calls[String(target.n)];
    else calls[String(target.n)] = c;
    update({ ...sc, calls });
  };
  const { state, called, uncalled } = scoreAt(sc, tl.rallies, inPlay && rally ? rally.start - 0.01 : t);
  const games = state.finishedGames.map(([a, b]) => `${a}-${b}`).join("  ");
  const missing = tl.rallies.filter((r) => r.end <= t && !sc.calls[String(r.n)]);

  return (
    <div className="mv-card mv-score">
      <h3>
        Score <span className="mv-chip" title="Tap who won each point; the score is worked out with pickleball rules">You call it</span>
      </h3>
      {called ? (
        <div className="mv-score-main">
          {(["A", "B"] as Side[]).map((k) => (
            <div key={k} className={`team ${state.serving === k ? "srv" : ""}`}>
              <i style={{ background: TEAM_COLOR[k] }} />
              <span>Team {k}</span>
              <b>{state.score[k]}</b>
            </div>
          ))}
          <div className="mv-sub" style={{ marginTop: 4 }}>
            {state.matchOver && state.winner ? `Match to Team ${state.winner}` : `Call: ${scoreCall(state)} · Team ${state.serving} serving`}
            {state.game > 1 || games ? ` · Game ${state.game}${games ? ` · ${games}` : ""}` : ""}
          </div>
        </div>
      ) : (
        <div className="mv-sub">After each point, tap the team that won it. The score, side-outs and server are worked out for you.</div>
      )}
      {target ? (
        <div className="mv-score-call">
          <div className="mv-sub">
            {inPlay ? `Rally ${target.n} in play. Who won it?` : `Rally ${target.n}: who won it?`}
          </div>
          <div className="btns">
            {(["A", "B"] as Side[]).map((k) => (
              <button key={k} className={call === k ? "on" : ""} style={{ ["--c" as any]: TEAM_COLOR[k] }} onClick={() => setCall(k)}>
                Team {k}
              </button>
            ))}
            <button className={`skip ${call === "none" ? "on" : ""}`} onClick={() => setCall("none")} title="Not a real point (warm-up, let, false rally)">
              Not a point
            </button>
          </div>
        </div>
      ) : null}
      <div className="mv-score-foot">
        <span className="mv-sub">
          {missing.length ? (
            <button className="mv-link" onClick={() => onSeek(Math.max(0, missing[0].end - 1))} title="Jump to the first point without a winner">
              {missing.length} point{missing.length === 1 ? "" : "s"} not called · go to first
            </button>
          ) : uncalled === 0 && called ? "All points so far called" : null}
        </span>
        <span className="mv-sub">{save === "saving" ? "Saving…" : save === "saved" ? "Saved" : save === "readonly" ? "View only" : save === "error" ? "Saved on this device only" : ""}</span>
      </div>
      <details className="mv-score-set">
        <summary>Settings</summary>
        <label>
          Format{" "}
          <select value={sc.format} onChange={(e) => update({ ...sc, format: e.target.value as ScoringFormat })}>
            {(Object.keys(FORMATS) as ScoringFormat[]).map((f) => (
              <option key={f} value={f}>
                {FORMATS[f].label}
              </option>
            ))}
          </select>
        </label>
        <label>
          First to serve{" "}
          <select value={sc.firstServer} onChange={(e) => update({ ...sc, firstServer: e.target.value === "B" ? "B" : "A" })}>
            <option value="A">Team A</option>
            <option value="B">Team B</option>
          </select>
        </label>
      </details>
    </div>
  );
}
