"use client";

import { TEAM_COLOR, autoScoreAt, type VisionTimeline } from "../../lib/vision";

// Estimated game score worked out by the AI from the video. Shown only when the
// worker was confident (camera behind the court, score likely within a point).
export function ScoreCard({ tl, t }: { tl: VisionTimeline; t: number }) {
  const sc = tl.score;
  if (!sc) return null; // older timelines: no card at all
  if (!sc.shown || !sc.points.length) {
    return (
      <div className="mv-card mv-score">
        <h3>Score</h3>
        <div className="mv-sub">
          {sc.reason === "camera_angle" ? "Film from behind the court to get an automatic score." : "No score for this video. The AI wasn't sure enough to show one."}
        </div>
      </div>
    );
  }
  const { last, next } = autoScoreAt(sc, t);
  const score = last?.score ?? { A: 0, B: 0 };
  const serving = (next ?? last)?.server;
  const servingTeam = serving?.[0] as "A" | "B" | undefined;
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
            <b className={last && !last.sure ? "unsure" : ""}>{score[k]}</b>
          </div>
        ))}
      </div>
      <div className="mv-sub" style={{ marginTop: 4 }}>
        {next ? (call ? `Next serve: ${call} · ${next.server} serving` : "") : last ? `End of video · ${score.A}-${score.B}` : ""}
        {last && !last.sure ? " · last point uncertain" : ""}
      </div>
      <div className="mv-note" style={{ marginTop: 6 }}>Counted from the start of this video. If it starts mid-game, it shows the points in the video, not the full game score.</div>
    </div>
  );
}
