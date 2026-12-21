import Link from "next/link";
import type { Match } from "../../lib/competition/types";
import {
  currentGame,
  divisionCode,
  getCourt,
  isLiveData,
  teamLabel,
  timeOf,
  winner,
} from "../../lib/competition/data";

export function LiveDot() {
  return <span className="cp-live-dot" aria-hidden="true" />;
}

export function StatusPill({ m }: { m: Match }) {
  switch (m.status) {
    case "live":
      return (
        <span className="cp-pill live">
          <LiveDot /> Live
        </span>
      );
    case "warmup":
      return <span className="cp-pill warn">Warm-up</span>;
    case "called":
      return <span className="cp-pill warn">Called</span>;
    case "final":
      return <span className="cp-pill">Final</span>;
    default:
      return <span className="cp-pill">{timeOf(m.startsAt)}</span>;
  }
}

export function SectionHead({ title, href, linkLabel }: { title: string; href?: string; linkLabel?: string }) {
  return (
    <div className="cp-section-head">
      <h2 className="section-title">{title}</h2>
      {href && <Link href={href}>{linkLabel ?? "See all"} →</Link>}
    </div>
  );
}

/** A live/upcoming match as a scoreboard card. Links to the court view. */
export function CourtCard({ m, compact }: { m: Match; compact?: boolean }) {
  const court = getCourt(m.courtId ?? "");
  const [a, b] = currentGame(m);
  const live = m.status === "live";
  const past = m.games.slice(0, -1);
  const body = (
    <>
      <div className="cp-court-top">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="cp-mono" style={{ color: "var(--text)" }}>{court?.name ?? "TBC"}</span>
          <StatusPill m={m} />
        </div>
        {m.streaming && <span className="cp-pill">▶ Streaming</span>}
      </div>
      {(["A", "B"] as const).map((side) => {
        const score = side === "A" ? a : b;
        const leads = live && score > (side === "A" ? b : a);
        return (
          <div className="cp-team" key={side}>
            <div className="cp-team-name">
              {live && m.servingTeam === side ? <i className="cp-serve" aria-label="Serving" /> : <i style={{ width: 7 }} />}
              <span>{teamLabel(side === "A" ? m.teamA : m.teamB)}</span>
            </div>
            {live && <div className={"cp-score" + (leads ? " lead" : "")}>{score}</div>}
          </div>
        );
      })}
      {!compact && (
        <div className="cp-mono" style={{ marginTop: 8, display: "flex", justifyContent: "space-between", gap: 8 }}>
          <span>
            {divisionCode(m.divisionId)} · {m.round}
            {live ? ` · Game ${m.games.length}${m.format === "sideout11" ? ` · Server ${m.serverNumber}` : ""}` : ` · ${timeOf(m.startsAt)}`}
          </span>
          {past.length > 0 && <span style={{ whiteSpace: "nowrap" }}>{past.map(([x, y]) => `${x}–${y}`).join(", ")}</span>}
        </div>
      )}
    </>
  );
  return court ? (
    <Link href={`/compete/live/${court.number}`} className="cp-court">
      {body}
    </Link>
  ) : (
    <div className="cp-court">{body}</div>
  );
}

/** One line in the order of play. */
export function MatchRow({ m, mine }: { m: Match; mine?: boolean }) {
  const court = getCourt(m.courtId ?? "");
  const w = winner(m);
  const inner = (
    <>
      <div className="cp-ct">{court ? `CT ${court.number}` : "TBC"}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="cp-mono" style={{ marginBottom: 2 }}>
          {divisionCode(m.divisionId)} · {m.round}
        </div>
        <div style={{ fontWeight: 600, fontSize: 14.5 }}>
          <span style={{ fontWeight: w === "A" ? 800 : 600 }}>{teamLabel(m.teamA)}</span>
          <span className="muted"> v </span>
          <span style={{ fontWeight: w === "B" ? 800 : 600 }}>{teamLabel(m.teamB)}</span>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
        {mine && <span className="cp-pill good">You</span>}
        {m.status === "final" ? (
          <span className="cp-mono" style={{ color: "var(--text)" }}>{m.games.map(([x, y]) => `${x}–${y}`).join(", ")}</span>
        ) : (
          <StatusPill m={m} />
        )}
      </div>
    </>
  );
  return court && m.status !== "scheduled" ? (
    <Link href={`/compete/live/${court.number}`} className={"cp-row" + (mine ? " mine" : "")}>
      {inner}
    </Link>
  ) : (
    <div className={"cp-row" + (mine ? " mine" : "")}>{inner}</div>
  );
}

export function PageIntro({ eyebrow, title, sub, right }: { eyebrow?: string; title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 12, flexWrap: "wrap", marginBottom: 18 }}>
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1 className="page-title">{title}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function SampleDataNote() {
  if (isLiveData()) return null;
  return (
    <p className="cp-mono" style={{ marginTop: 28, color: "var(--text-dim)" }}>
      Sample data · 88 Winter Open · live data switches on when the competition tables are added to Supabase
    </p>
  );
}
