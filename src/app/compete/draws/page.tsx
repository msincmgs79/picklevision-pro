import Link from "next/link";
import { LiveDot, PageIntro, SampleDataNote } from "../../../components/competition/ui";
import { currentGame, getEvent, getMatches, teamLabel, timeOf, winner, getCourt } from "../../../lib/competition/data";

const ROUNDS = [
  ["R16", "Round of 16"],
  ["QF", "Quarterfinals"],
  ["SF", "Semifinals"],
  ["F", "Final"],
] as const;

// Reads ?d= / ?day= filters, so render per request.
export const dynamic = "force-dynamic";

export default function Draws({ searchParams }: { searchParams: { d?: string } }) {
  const event = getEvent();
  const div = event.divisions.find((d) => d.id === searchParams.d) ?? event.divisions[0];
  const ms = getMatches().filter((m) => m.divisionId === div.id);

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
