import { notFound } from "next/navigation";
import LiveRefresh from "../../../components/competition/LiveRefresh";
import { loadCompetition } from "../../../lib/competition/load";
import { divisionCode, getClub, getCourtByNumber, getEvent, matchOnCourt, teamLabel } from "../../../lib/competition/data";

export const metadata = { title: "Stream score overlay" };
export const dynamic = "force-dynamic";

// Transparent page for an OBS browser source (1920×1080). ?preview=1 shows a
// dark stand-in for the camera so it can be checked in a normal browser.
export default async function Overlay({ params, searchParams }: { params: { court: string }; searchParams: { preview?: string } }) {
  const data = await loadCompetition();
  const court = getCourtByNumber(Number(params.court));
  if (!court) notFound();
  const { now } = matchOnCourt(court.id);
  const club = getClub();
  const event = getEvent();
  const preview = searchParams.preview === "1";
  return (
    <>
      <style>{`html,body{background:${preview ? "#1b2333" : "transparent"} !important}`}</style>
      <div className="ov-root">
        {now && now.status === "live" ? (
          <div className="ov-bug">
            <div className="ov-head">
              <span className="cp-mono" style={{ color: "var(--text)" }}>{club.slug} · {event.name} · {divisionCode(now.divisionId)} · {now.round}</span>
              <span className="cp-mono">Game {now.games.length}</span>
            </div>
            {(["A", "B"] as const).map((s) => (
              <div className="ov-row" key={s}>
                <span style={{ display: "flex", alignItems: "center", gap: "0.5em" }}>
                  <i className="cp-serve" style={{ visibility: now.servingTeam === s ? "visible" : "hidden", width: "0.45em", height: "0.45em" }} />
                  {teamLabel(s === "A" ? now.teamA : now.teamB).toUpperCase()}
                </span>
                <span className="ov-g">
                  {now.games.map((g, i) => {
                    const v = s === "A" ? g[0] : g[1];
                    return i === now.games.length - 1 ? <span key={i} className="now">{v}</span> : <span key={i} className="past">{v}</span>;
                  })}
                </span>
              </div>
            ))}
          </div>
        ) : null}
        {club.poweredBy && (
          <div className="ov-brand">PICKLE<span>VISION</span></div>
        )}
      </div>
      <LiveRefresh clubId={data.clubId} />
    </>
  );
}
