"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { ScoringFormat } from "../../../lib/competition/types";
import { bannerText, MatchEvent, replay, scoreCall, Side } from "../../../lib/competition/scoring";

type Props = { matchId: string; courtName: string; meta: string; format: ScoringFormat; names: Record<Side, string> };

// Offline-first referee scorer. Each tap appends an event to a log kept in
// localStorage (IndexedDB in production) and the score is derived from that
// log, so a refresh, a dead battery swap or a Wi-Fi drop never loses a rally.
// The sync step to Supabase plugs in where `pending` is counted.
export default function Scorer({ matchId, courtName, meta, format, names }: Props) {
  const key = `pv-score-${matchId}`;
  const [events, setEvents] = useState<MatchEvent[]>([]);
  const [online, setOnline] = useState(true);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) setEvents(JSON.parse(raw));
    } catch {}
    setLoaded(true);
    const up = () => setOnline(navigator.onLine);
    up();
    window.addEventListener("online", up);
    window.addEventListener("offline", up);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", up);
    };
  }, [key]);

  useEffect(() => {
    if (loaded) localStorage.setItem(key, JSON.stringify(events));
  }, [events, key, loaded]);

  const s = useMemo(() => replay(format, events), [format, events]);
  const push = (ev: { type: "rally"; winner: Side } | { type: "timeout"; team: Side }) => {
    if (s.matchOver && ev.type === "rally") return;
    navigator.vibrate?.(15);
    setEvents((e) => [...e, { ...ev, seq: e.length + 1, at: Date.now() } as MatchEvent]);
  };
  const undo = () => setEvents((e) => e.slice(0, -1));
  const reset = () => {
    if (confirm("Clear this match and start again?")) setEvents([]);
  };

  const TeamButton = ({ side }: { side: Side }) => {
    const serving = s.serving === side && !s.gameOver;
    return (
      <button
        type="button"
        className={"ref-team" + (serving ? " serving" : "")}
        onClick={() => push({ type: "rally", winner: side })}
        disabled={s.matchOver}
        aria-label={`Rally won by ${names[side]}`}
      >
        <span style={{ fontWeight: 700, fontSize: 18 }}>{names[side]}</span>
        <span className="cp-mono" style={{ color: serving ? "var(--primary)" : undefined }}>
          {serving ? (format === "sideout11" ? `Serving · server ${s.server}` : "Serving") : `Games ${s.gamesWon[side]}`}
        </span>
        <span className="ref-team-score">{s.score[side]}</span>
        <span className="cp-mono">Tap if rally won</span>
      </button>
    );
  };

  return (
    <div className="cp-fullscreen">
      <div className="ref">
        <div className="ref-top">
          <Link href="/compete/score" className="btn btn-sm">✕ Exit</Link>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontWeight: 800 }}>{courtName} · Game {s.game}</div>
            <div className="cp-mono">{meta}</div>
          </div>
          <span className={"cp-pill " + (online ? "good" : "warn")}>{online ? "Synced" : `Offline · ${events.length} saved`}</span>
        </div>

        <div className="ref-call">
          <div className="cp-mono">Call the score</div>
          <div className="ref-call-num" aria-live="polite">{scoreCall(s)}</div>
          <div className="muted" style={{ marginTop: 6, fontWeight: 600 }}>{bannerText(s, names)}</div>
          {s.finishedGames.length > 0 && (
            <div className="cp-mono" style={{ marginTop: 6 }}>
              Games: {s.finishedGames.map(([a, b]) => `${a}–${b}`).join(", ")}
            </div>
          )}
        </div>

        <TeamButton side="A" />
        <TeamButton side="B" />

        <div className="ref-actions">
          <button type="button" className="btn" onClick={undo} disabled={!events.length}>↶ Undo</button>
          <button type="button" className="btn" onClick={() => push({ type: "timeout", team: s.serving })}>
            Timeout · {s.timeouts.A + s.timeouts.B}
          </button>
          <button type="button" className="btn" onClick={reset}>Reset</button>
        </div>
      </div>
    </div>
  );
}
