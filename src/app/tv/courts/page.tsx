import { LiveDot } from "../../../components/competition/ui";
import { currentGame, divisionCode, getClub, getCourts, getEvent, matchOnCourt, teamLabel, timeOf } from "../../../lib/competition/data";

export const metadata = { title: "Venue TV – live courts" };

// Kiosk page for a 1080p TV (Android TV + Fully Kiosk). Sized in vw so it
// fills any screen; readable from across the hall.
export default function TvCourts() {
  const club = getClub();
  const event = getEvent();
  return (
    <div className="tv">
      <div className="tv-head">
        <div style={{ display: "flex", alignItems: "center", gap: "1.2em" }}>
          <div className="cp-club-logo" style={{ width: "3.6em", height: "3.6em", fontSize: "1.4em" }}>{club.slug}</div>
          <div>
            <div className="tv-title">{event.name}</div>
            <div className="cp-mono" style={{ fontSize: "1em", marginTop: "0.4em" }}>{club.name} · {event.dayLabel}</div>
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div className="cp-mono" style={{ fontSize: "1em" }}>Scan to follow</div>
          <div style={{ fontWeight: 800, fontSize: "1.5em" }}>{club.slug}.yourplatform.app</div>
        </div>
      </div>
      <div className="tv-grid">
        {getCourts().map((c) => {
          const { now, next } = matchOnCourt(c.id);
          const live = now?.status === "live";
          const m = now ?? next;
          const [a, b] = m ? currentGame(m) : [0, 0];
          return (
            <div key={c.id} className={"tv-court" + (live ? " live" : "")}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "1.3em" }}>
                <b>{c.name}</b>
                {live ? (
                  <span className="cp-pill live" style={{ fontSize: "0.8em" }}><LiveDot /> Live</span>
                ) : (
                  <span className="cp-pill" style={{ fontSize: "0.8em" }}>{now?.status === "warmup" ? "Warm-up" : "Free"}</span>
                )}
              </div>
              {m ? (
                live ? (
                  <div>
                    {(["A", "B"] as const).map((s) => (
                      <div className="tv-team" key={s}>
                        <span style={{ display: "flex", alignItems: "center", gap: "0.4em" }}>
                          {m.servingTeam === s && <i className="cp-serve" style={{ width: "0.5em", height: "0.5em" }} />}
                          {teamLabel(s === "A" ? m.teamA : m.teamB)}
                        </span>
                        <span className={"cp-score" + ((s === "A" ? a > b : b > a) ? " lead" : "")}>{s === "A" ? a : b}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: "1.4em" }}>
                    <div className="cp-mono" style={{ fontSize: "0.7em" }}>Up next</div>
                    <div style={{ fontWeight: 700 }}>{teamLabel(m.teamA)}</div>
                    <div className="muted">v</div>
                    <div style={{ fontWeight: 700 }}>{teamLabel(m.teamB)}</div>
                  </div>
                )
              ) : (
                <div style={{ fontSize: "1.4em" }}>
                  <div className="cp-mono" style={{ fontSize: "0.7em" }}>Up next</div>
                  <div style={{ fontWeight: 700 }}>{c.nextLabel}</div>
                </div>
              )}
              <div className="tv-foot">
                <span>{m ? `${divisionCode(m.divisionId)} ${m.round}${live ? ` · G${m.games.length}` : ` · ${timeOf(m.startsAt)}`}` : ""}</span>
                <span>{live && m && m.games.length > 1 ? m.games.slice(0, -1).map(([x, y]) => `${x}–${y}`).join(", ") : ""}</span>
              </div>
            </div>
          );
        })}
      </div>
      <div className="tv-foot" style={{ fontSize: "1.3em" }}>
        <span><b style={{ color: "var(--text)" }}>Just finished</b> · Tanaka / Reyes beat Smith / Boonmee 11–5, 11–7 &nbsp;·&nbsp; Upset: Haddad / Ng (3.31) over Lee / Ortiz (3.70)</span>
        <span style={{ fontWeight: 900, color: "var(--text)" }}>POWERED BY PICKLE<span style={{ color: "var(--primary)" }}>VISION</span></span>
      </div>
    </div>
  );
}
