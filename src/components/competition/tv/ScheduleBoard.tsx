import TvHead, { TvFoot } from "./TvHead";
import { LiveDot } from "../ui";
import { dayOf, divisionCode, getCourt, getEvent, getMatches, teamLabel, timeOf } from "../../../lib/competition/data";

/** Today's order of play: what is on now and what is next, by time slot. */
export default function ScheduleBoard() {
  const event = getEvent();
  const ms = getMatches()
    .filter((m) => dayOf(m.startsAt) === event.startDate && m.status !== "final")
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .slice(0, 10);
  return (
    <div className="tv">
      <TvHead title="Order of play" sub={`${event.name} · today`} />
      <div style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 1fr", gridAutoRows: "min-content", gap: "1vw", alignContent: "start" }}>
        {ms.map((m) => {
          const court = getCourt(m.courtId ?? "");
          const live = m.status === "live";
          return (
            <div key={m.id} className={"tv-court" + (live ? " live" : "")} style={{ flexDirection: "row", alignItems: "center", gap: "1.2em", padding: "0.9em 1.2em" }}>
              <div style={{ fontSize: "1.9em", fontWeight: 900, minWidth: "3.2em", fontVariantNumeric: "tabular-nums" }}>{timeOf(m.startsAt)}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="cp-mono" style={{ fontSize: "0.95em" }}>{divisionCode(m.divisionId)} · {m.roundLabel}</div>
                <div style={{ fontSize: "1.45em", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {teamLabel(m.teamA)} <span className="muted">v</span> {teamLabel(m.teamB)}
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: "1.5em", fontWeight: 800 }}>{court ? `Court ${court.number}` : "TBC"}</div>
                {live ? (
                  <span className="cp-pill live" style={{ fontSize: "0.9em" }}><LiveDot /> Live</span>
                ) : (
                  <span className="cp-mono" style={{ fontSize: "0.9em" }}>{m.status === "warmup" ? "Warm-up" : m.status === "called" ? "Called" : "Next"}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <TvFoot left="Courts can change on the day — the app always shows the latest" />
    </div>
  );
}
