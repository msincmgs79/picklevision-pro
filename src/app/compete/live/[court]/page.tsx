import Link from "next/link";
import { notFound } from "next/navigation";
import { LiveDot, SampleDataNote, StatusPill } from "../../../../components/competition/ui";
import {
  currentGame,
  divisionName,
  getCourtByNumber,
  getEvent,
  matchOnCourt,
  teamLabel,
  teamPlayers,
  timeOf,
} from "../../../../lib/competition/data";
import { loadCompetition } from "../../../../lib/competition/load";
import { youtubeEmbed } from "../../../../lib/competition/youtube";

export default async function CourtView({ params }: { params: { court: string } }) {
  await loadCompetition();
  const court = getCourtByNumber(Number(params.court));
  if (!court) notFound();
  const { now, next } = matchOnCourt(court.id);
  const m = now ?? next;
  const event = getEvent();

  if (!m) {
    return (
      <div className="card" style={{ textAlign: "center", padding: 40 }}>
        <div className="section-title">{court.name} is free</div>
        <p className="muted" style={{ marginTop: 6 }}>{court.nextLabel ?? "No match scheduled yet."}</p>
        <Link href="/compete/live" className="btn" style={{ marginTop: 14 }}>← All courts</Link>
      </div>
    );
  }

  const [a, b] = currentGame(m);
  const video = youtubeEmbed(court.youtube);
  const live = m.status === "live";
  const gameCols = Math.max(m.games.length, 1);

  return (
    <div style={{ maxWidth: 760 }}>
      <Link href="/compete/live" className="muted" style={{ fontSize: 13.5, fontWeight: 600 }}>← All courts</Link>
      <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "10px 0 14px", flexWrap: "wrap" }}>
        <h1 className="page-title">{court.name}</h1>
        <StatusPill m={m} />
        {(m.streaming || video) && <span className="cp-pill">▶ YouTube</span>}
      </div>

      {video && (
        <div style={{ position: "relative", paddingTop: "56.25%", borderRadius: 14, overflow: "hidden", border: "1px solid var(--line)", marginBottom: 14, background: "#000" }}>
          <iframe
            src={video}
            title={`${court.name} live stream`}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }}
          />
        </div>
      )}

      <section className="cp-hero" style={{ textAlign: "center" }}>
        <div className="cp-mono">
          {event.name} · {divisionName(m.divisionId)} · {m.roundLabel}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 12, marginTop: 14 }}>
          <div style={{ fontWeight: 700, fontSize: 16, textAlign: "right" }}>{teamLabel(m.teamA).toUpperCase()}</div>
          <div style={{ fontSize: 54, fontWeight: 900, fontVariantNumeric: "tabular-nums", lineHeight: 1 }}>
            {live ? (
              <>
                <span style={{ color: a >= b ? "var(--primary)" : undefined }}>{a}</span>
                <span className="muted"> – </span>
                <span style={{ color: b > a ? "var(--primary)" : undefined }}>{b}</span>
              </>
            ) : (
              <span style={{ fontSize: 22 }}>{timeOf(m.startsAt)}</span>
            )}
          </div>
          <div style={{ fontWeight: 700, fontSize: 16, textAlign: "left" }}>{teamLabel(m.teamB).toUpperCase()}</div>
        </div>
      </section>

      <div className="card" style={{ marginTop: 14, padding: 0, overflowX: "auto" }}>
        <table>
          <thead>
            <tr>
              <th>Team</th>
              {Array.from({ length: gameCols }, (_, i) => (
                <th key={i} style={{ textAlign: "center" }}>{live && i === gameCols - 1 ? "Now" : `G${i + 1}`}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(["A", "B"] as const).map((side) => {
              const id = side === "A" ? m.teamA : m.teamB;
              const ps = teamPlayers(id);
              return (
                <tr key={side}>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {live && m.servingTeam === side && <i className="cp-serve" aria-label="Serving" />}
                      <div>
                        <div style={{ fontWeight: 700 }}>
                          {ps.length
                            ? ps.map((p, i) => (
                                <span key={p.id}>
                                  {i > 0 && " / "}
                                  <Link href={`/compete/players/${p.id}`}>{p.short}</Link>
                                </span>
                              ))
                            : teamLabel(id)}
                        </div>
                        <div className="cp-mono">
                          {live && m.servingTeam === side ? `Serving · server ${m.serverNumber} · ` : ""}
                          {ps.length ? `DUPR ${ps.map((p) => p.dupr.toFixed(2)).join(" · ")}` : ""}
                        </div>
                      </div>
                    </div>
                  </td>
                  {Array.from({ length: gameCols }, (_, i) => {
                    const g = m.games[i];
                    const v = g ? (side === "A" ? g[0] : g[1]) : "";
                    const isNow = live && i === gameCols - 1;
                    return (
                      <td key={i} style={{ textAlign: "center", fontWeight: isNow ? 900 : 600, fontSize: isNow ? 20 : 15, color: isNow ? "var(--primary)" : undefined }}>
                        {v}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {live && (
        <div className="card" style={{ marginTop: 14 }}>
          <div className="section-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <LiveDot /> Last points
          </div>
          <div className="cp-list" style={{ marginTop: 10, gap: 0 }}>
            {[
              [`Point ${teamLabel(m.teamA)}`, `${a}–${b}`, "10:31"],
              ["Side out", `server ${m.serverNumber}`, "10:30"],
              [`Point ${teamLabel(m.teamA)}`, `${Math.max(a - 1, 0)}–${b}`, "10:29"],
            ].map(([t, d, at], i) => (
              <div key={i} style={{ display: "flex", justifyContent: "space-between", padding: "9px 0", borderTop: i ? "1px solid var(--border)" : undefined }}>
                <span><b>{t}</b> <span className="muted">· {d}</span></span>
                <span className="cp-mono">{at}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: "flex", gap: 10, marginTop: 14, flexWrap: "wrap" }}>
        {m.streaming && (
          <a className="btn" href="https://www.youtube.com/" target="_blank" rel="noreferrer">▶ Open on YouTube</a>
        )}
        <Link className="btn btn-primary" href="/matches/new">✦ Get AI clips of this match</Link>
      </div>
      <SampleDataNote />
    </div>
  );
}
