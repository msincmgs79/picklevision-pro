"use client";

import { LAST_POINT_LEAD_S, TEAM_COLOR, autoScoreAt, type VisionTimeline } from "../../lib/vision";

// Estimated game score worked out by the AI from the video. Shown only when the
// worker was confident (camera behind the court, score likely within a point).
const POINT_FLASH_S = 4; // how long the card highlights a point that just ended

export function ScoreCard({ tl, t }: { tl: VisionTimeline; t: number }) {
  const sc = tl.score;
  if (!sc) return null; // older timelines: no card at all
  if (!sc.shown || !sc.points.length) {
    return (
      <div className="mv-card mv-score">
        <h3>Score</h3>
        <div className="mv-sub">
          {sc.reason === "camera_angle" ? "No score, because this wasn't filmed from behind the baseline. Film from there next time to get one." : "No score for this video. The AI wasn't sure enough to show one."}
        </div>
      </div>
    );
  }
  const { last, next } = autoScoreAt(sc, t, tl.video.duration);
  const score = last?.score ?? { A: 0, B: 0 };
  const serving = (next ?? last)?.server;
  const servingTeam = serving?.[0] as "A" | "B" | undefined;
  // What the last point did, so the card visibly moves even on side-outs (only
  // the serving team can score, so many points leave the numbers unchanged).
  const what = last
    ? last.scored
      ? `Point to Team ${last.winner} · ${score.A}-${score.B}`
      : next && next.server[0] === last.server[0]
        ? `No point · second server ${next.server}`
        : `No point · side out, Team ${next ? next.server[0] : last.winner} to serve`
    : null;
  const fresh = !!last && t - Math.max(last.t, Math.min(last.end, (tl.video.duration || Infinity) - LAST_POINT_LEAD_S)) < POINT_FLASH_S;
  const call =
    next && servingTeam ? `${score[servingTeam]}-${score[servingTeam === "A" ? "B" : "A"]}-${next.serverNumber}` : null;
  return (
    <div className="mv-card mv-score">
      <h3>
        Score <span className="mv-chip" title="Worked out by AI from who served next and how each point ended">Estimated</span>
      </h3>
      <div className="mv-score-main">
        {(["A", "B"] as const).map((k) => (
          <div key={k} className={`team ${next && servingTeam === k ? "srv" : ""}`}>
            <i style={{ background: TEAM_COLOR[k] }} />
            <span>Team {k}</span>
            <b key={`${k}${score[k]}`} className={`${last && !last.sure ? "unsure" : ""} ${fresh && last?.scored && last.winner === k ? "bump" : ""}`}>{score[k]}</b>
          </div>
        ))}
      </div>
      {what ? (
        <div className={`mv-point ${fresh ? "fresh" : ""} ${last?.scored ? "scored" : ""}`} key={last?.n} aria-live="polite">
          <span className="mv-sub">Point {last?.n} of {sc.points.length}</span> {what}
        </div>
      ) : null}
      <div className="mv-sub" style={{ marginTop: 4 }}>
        {next ? (call ? `${t >= next.t ? "Serving now" : "Next serve"}: ${call} · ${next.server}` : "") : last
            ? sc.finished
              ? `Game over · Team ${score.A > score.B ? "A" : "B"} wins ${score.A}-${score.B}`
              : sc.finished === false
                ? `End of video · ${score.A}-${score.B} (the game wasn't finished in this video)`
                : `End of video · ${score.A}-${score.B}`
            : ""}
        {last && !last.sure ? " · last point uncertain" : ""}
      </div>
      <div className="mv-note" style={{ marginTop: 6 }}>Counted from the start of this video. If it starts mid-game, it shows the points in the video, not the full game score.</div>
    </div>
  );
}
