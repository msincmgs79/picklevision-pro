import Link from "next/link";
import type { Player } from "../../lib/competition/types";
import { getClub, getCourt, matchesForPlayer, nextMatchFor, teamLabel, timeOf, getTeam } from "../../lib/competition/data";
import { MatchRow, SectionHead } from "./ui";

export default function PlayerProfile({ p, isMe }: { p: Player; isMe?: boolean }) {
  const club = getClub();
  const { next } = nextMatchFor(p.id);
  const results = matchesForPlayer(p.id).filter((m) => m.status === "final" || m.status === "live");
  return (
    <div style={{ maxWidth: 820 }}>
      <section className="cp-hero">
        <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
          <div className="cp-avatar" aria-hidden="true">{p.initials}</div>
          <div style={{ flex: 1, minWidth: 180 }}>
            <div className="eyebrow">{isMe ? "You" : "Player"}</div>
            <h1 className="page-title">{p.name}</h1>
            <div className="muted" style={{ fontSize: 14 }}>
              {club.name} · {p.hand}-handed
            </div>
            <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
              <span className="cp-pill good">Member</span>
              {p.ladder && <span className="cp-pill">{p.ladder}</span>}
            </div>
          </div>
          {!isMe && <button className="btn" type="button">+ Follow</button>}
        </div>
        <div className="grid" style={{ gridTemplateColumns: "repeat(3, 1fr)", marginTop: 18 }}>
          <div className="stat">
            <div className="stat-label">DUPR doubles</div>
            <div className="stat-value">{p.dupr.toFixed(2)}</div>
          </div>
          <div className="stat">
            <div className="stat-label">W–L 2026</div>
            <div className="stat-value">{p.winLoss[0]}–{p.winLoss[1]}</div>
          </div>
          <div className="stat">
            <div className="stat-label">Ladder</div>
            <div className="stat-value">{p.ladderRank ? `#${p.ladderRank}` : "—"}</div>
          </div>
        </div>
      </section>

      <SectionHead title="Recent form" />
      <div className="cp-form" aria-label={`Recent form: ${p.form.join(" ")}`}>
        {p.form.map((f, i) => (
          <span key={i} className={f === "W" ? "w" : "l"}>{f}</span>
        ))}
      </div>

      <SectionHead title="PickleVision analysis" href={isMe ? "/ratings" : undefined} linkLabel="Open my ratings" />
      <div className="card">
        {p.pvUserId ? (
          <>
            <div className="cp-mono">Last 5 matches</div>
            <div className="grid" style={{ gridTemplateColumns: "repeat(2, 1fr)", marginTop: 10 }}>
              <div>
                <div style={{ fontSize: 28, fontWeight: 900 }}>62%</div>
                <div className="muted" style={{ fontSize: 13.5 }}>Third shots that are drops</div>
              </div>
              <div>
                <div style={{ fontSize: 28, fontWeight: 900 }}>1.8s</div>
                <div className="muted" style={{ fontSize: 13.5 }}>Avg time to reach the kitchen</div>
              </div>
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 14, flexWrap: "wrap" }}>
              <Link href="/review" className="btn">▷ Watch highlight clips</Link>
              {isMe && <Link href="/trends" className="btn">◷ Trends &amp; matchups</Link>}
            </div>
          </>
        ) : (
          <div className="muted" style={{ fontSize: 14 }}>
            {p.name.split(" ")[0]} hasn’t linked PickleVision yet. Court-camera matches will appear here once they do.
          </div>
        )}
      </div>

      {next && (
        <>
          <SectionHead title="Up next" />
          <div className="cp-row mine">
            <div className="cp-ct">{next.courtId ? `CT ${getCourt(next.courtId)?.number}` : "TBC"}</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600 }}>
                {next.roundLabel} v{" "}
                {teamLabel(getTeam(next.teamA)?.playerIds.includes(p.id) ? next.teamB : next.teamA)}
              </div>
              <div className="cp-mono">{timeOf(next.startsAt)}</div>
            </div>
          </div>
        </>
      )}

      <SectionHead title="Results" />
      <div className="cp-list">
        {results.length ? results.map((m) => <MatchRow key={m.id} m={m} />) : <div className="card muted">No results yet this season.</div>}
      </div>
    </div>
  );
}
