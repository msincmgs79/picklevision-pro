import Link from "next/link";
import { PageIntro } from "../../../components/competition/ui";
import { getCourts, matchOnCourt, teamLabel } from "../../../lib/competition/data";
import { loadCompetition } from "../../../lib/competition/load";
import RefereeCodeForm from "./RefereeCodeForm";

export default async function RefereeEntry() {
  const data = await loadCompetition();
  const courts = getCourts()
    .map((c) => ({ c, m: matchOnCourt(c.id).now }))
    .filter((x) => x.m);

  return (
    <div style={{ maxWidth: 560 }}>
      <PageIntro eyebrow="Referee" title="Score a match" sub="Big buttons, works offline, every tap updates TVs, the stream and fans' phones." />
      <RefereeCodeForm live={!!data.backend} />

      {!data.live && courts.length > 0 && (
        <>
          <div className="cp-section-head">
            <h2 className="section-title">Sample matches to try</h2>
          </div>
          <div className="cp-list">
            {courts.map(({ c, m }) => (
              <Link key={c.id} href={`/score/${c.number}`} className="cp-row">
                <div className="cp-ct">CT {c.number}</div>
                <div style={{ flex: 1, fontWeight: 600 }}>
                  {teamLabel(m!.teamA)} <span className="muted">v</span> {teamLabel(m!.teamB)}
                </div>
                <span className="cp-mono">{c.scorer ? `Scorer: ${c.scorer}` : "Open"}</span>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
