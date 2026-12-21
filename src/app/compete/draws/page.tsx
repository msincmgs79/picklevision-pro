import Link from "next/link";
import { LiveDot, PageIntro, SampleDataNote } from "../../../components/competition/ui";
import { currentGame, getEvent, getMatches, teamLabel, timeOf, winner, getCourt } from "../../../lib/competition/data";
import { loadCompetition } from "../../../lib/competition/load";

const ORDER = ["RR1", "RR2", "RR3", "RR4", "RR5", "RR6", "RR7", "R64", "R32", "R16", "QF", "SF", "F"];

// Reads ?d= / ?day= filters, so render per request.
export const dynamic = "force-dynamic";

export default async function Draws({ searchParams }: { searchParams: { d?: string } }) {
  await loadCompetition();
  const event = getEvent();
  const div = event.divisions.find((d) => d.id === searchParams.d) ?? event.divisions[0];
  if (!div)
    return (
      <div className="card" style={{ textAlign: "center", padding: 36 }}>
        <div className="section-title">No draws published yet</div>
        <p className="muted" style={{ marginTop: 6 }}>Draws appear here as soon as the tournament director publishes them.</p>
      </div>
    );
  const ms = getMatches().filter((m) => m.divisionId === div.id);
  const ROUNDS = Array.from(new Set(ms.map((m) => m.round)))
    .sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
    .map((r) => [r, ms.find((m) => m.round === r)?.roundLabel.replace(/^.* · /, "") ?? r] as const);

  return (
    <div>
      <PageIntro title="Draws" sub={`${event.name} · ${div.name}`} />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 18 }}>
        {event.divisions.map((d) => (
          <Link key={d.id} href={`/compete/draws?d=${d.id}`} className={"chip" + (d.id === div.id ? " active" : "")} style={{ minHeight: 36, display: "inline-flex", alignItems: "center" }}>
            {d.code}
          </Link>
        ))}
      </div>
      {ms.length === 0 ? (
        <div className="card muted">The draw for {div.name} is published after check-in closes.</div>
      ) : (
        <div className="cp-bracket">
          {ROUNDS.map(([code, label]) => {
            const rm = ms.filter((m) => m.round === code);
            if (!rm.length) return null;
            const done = rm.filter((m) => m.status === "final").length;
            return (
              <div className="cp-round" key={code}>
                <div className="cp-round-head">
                  <div className="section-title" style={{ fontSize: 15 }}>{label}</div>
                  <span className="cp-mono">{done}/{rm.length} done</span>
                </div>
                {rm.map((m) => {
                  const w = winner(m);
                  const [a, b] = currentGame(m);
                  const court = getCourt(m.courtId ?? "");
                  const scoreFor = (side: "A" | "B") =>
                    m.status === "final"
                      ? m.games.map((g) => (side === "A" ? g[0] : g[1])).join(" ")
                      : m.status === "live"
                      ? String(side === "A" ? a : b)
                      : "";
                  return (
                    <Link key={m.id} href={court ? `/compete/live/${court.number}` : "/compete/schedule"} className={"cp-bm" + (m.status === "live" ? " live" : "")}>
                      <div className="cp-bm-meta">
                        <span className="cp-mono">{court ? `CT ${court.number}` : "Court TBC"} · {timeOf(m.startsAt)}</span>
                        <span className="cp-mono" style={{ color: m.status === "live" ? "var(--primary)" : undefined, display: "flex", gap: 6, alignItems: "center" }}>
                          {m.status === "live" && <LiveDot />}
                          {m.status === "final" ? "Final" : m.status === "live" ? "Live" : ""}
                        </span>
                      </div>
                      {(["A", "B"] as const).map((side) => {
                        const label = teamLabel(side === "A" ? m.teamA : m.teamB);
                        const tbd = label.startsWith("Winner");
                        return (
                          <div key={side} className={"cp-bm-team" + (w === side ? " won" : "") + (tbd ? " tbd" : "")}>
                            <span>{label}</span>
                            <span style={{ fontVariantNumeric: "tabular-nums", color: m.status === "live" ? "var(--primary)" : undefined }}>{scoreFor(side)}</span>
                          </div>
                        );
                      })}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
      <SampleDataNote />
    </div>
  );
}
