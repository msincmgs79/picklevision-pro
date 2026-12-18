import TvHead, { TvFoot } from "./TvHead";
import { LiveDot } from "../ui";
import { currentGame, getCourt, getEvent, getMatches, teamLabel, timeOf, winner } from "../../../lib/competition/data";

const ROUNDS = [
  ["R16", "Round of 16"],
  ["QF", "Quarterfinals"],
  ["SF", "Semifinals"],
  ["F", "Final"],
] as const;

/** One division's bracket, sized for a 1080p TV. */
export default function DrawBoard({ divisionId }: { divisionId: string }) {
  const event = getEvent();
  const div = event.divisions.find((d) => d.id === divisionId)!;
  const ms = getMatches().filter((m) => m.divisionId === div.id);
  return (
    <div className="tv">
      <TvHead title={`Draw · ${div.name}`} sub={`${event.name} · ${div.code}`} />
      <div style={{ flex: 1, display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "1.4em", minHeight: 0 }}>
        {ROUNDS.map(([code, label]) => {
          const rm = ms.filter((m) => m.round === code);
          return (
            <div key={code} style={{ display: "flex", flexDirection: "column", gap: "0.8em", minHeight: 0 }}>
              <div style={{ fontSize: "1.5em", fontWeight: 800 }}>{label}</div>
              <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "space-around", gap: "0.6em" }}>
              {rm.map((m) => {
                const w = winner(m);
                const [a, b] = currentGame(m);
                const court = getCourt(m.courtId ?? "");
                const live = m.status === "live";
                return (
                  <div key={m.id} className={"cp-bm" + (live ? " live" : "")} style={{ fontSize: rm.length > 4 ? "0.95em" : "1.3em", flexShrink: 0 }}>
                    <div className="cp-bm-meta">
                      <span className="cp-mono" style={{ fontSize: "0.75em" }}>{court ? `CT ${court.number}` : "Court TBC"} · {timeOf(m.startsAt)}</span>
                      <span className="cp-mono" style={{ fontSize: "0.75em", color: live ? "var(--primary)" : undefined, display: "flex", gap: 6, alignItems: "center" }}>
                        {live && <LiveDot />}
                        {m.status === "final" ? "Final" : live ? "Live" : ""}
                      </span>
                    </div>
                    {(["A", "B"] as const).map((s) => {
                      const label = teamLabel(s === "A" ? m.teamA : m.teamB);
                      const score =
                        m.status === "final" ? m.games.map((g) => (s === "A" ? g[0] : g[1])).join(" ") : live ? String(s === "A" ? a : b) : "";
                      return (
                        <div key={s} className={"cp-bm-team" + (w === s ? " won" : "") + (label.startsWith("Winner") ? " tbd" : "")}>
                          <span>{label}</span>
                          <span style={{ fontVariantNumeric: "tabular-nums", color: live ? "var(--primary)" : undefined }}>{score}</span>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
              {rm.length === 0 && <div className="muted" style={{ fontSize: "1.1em" }}>To be drawn</div>}
              </div>
            </div>
          );
        })}
      </div>
      <TvFoot left={`Full draw on your phone: scan the code or open the app`} />
    </div>
  );
}
