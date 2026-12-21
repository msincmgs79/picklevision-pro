import Link from "next/link";
import { PageIntro, SampleDataNote } from "../../../components/competition/ui";
import { getLadderPools, getMe, getPlayer } from "../../../lib/competition/data";
import { loadCompetition } from "../../../lib/competition/load";

export default async function Ladder() {
  await loadCompetition();
  const pools = getLadderPools();
  const me = getMe();
  if (!pools.length)
    return (
      <div className="card" style={{ textAlign: "center", padding: 36 }}>
        <div className="section-title">No ladder results yet</div>
        <p className="muted" style={{ marginTop: 6 }}>Ladder nights appear here once the club runs one.</p>
      </div>
    );
  return (
    <div>
      <PageIntro
        eyebrow="Ladder night"
        title="Wed 17 Dec results"
        sub="20 players · 4 pools · top two move up a pool, bottom two move down."
      />
      <div className="grid" style={{ gridTemplateColumns: "repeat(2, 1fr)" }}>
        {pools.map((pool) => (
          <div key={pool.name} className="card" style={{ padding: 0 }}>
            <div className="section-title" style={{ padding: "14px 16px 4px" }}>{pool.name}</div>
            <table>
              <thead>
                <tr>
                  <th style={{ width: 36 }}>#</th>
                  <th>Player</th>
                  <th style={{ textAlign: "right" }}>W</th>
                  <th style={{ textAlign: "right" }}>+/–</th>
                  <th style={{ textAlign: "center", width: 40 }}><span className="sr-only">Move</span></th>
                </tr>
              </thead>
              <tbody>
                {pool.rows.map((r, i) => {
                  const pl = getPlayer(r.playerId)!;
                  return (
                    <tr key={r.playerId} style={r.playerId === me?.id ? { background: "rgba(163,230,53,0.07)" } : undefined}>
                      <td className="muted">{i + 1}</td>
                      <td>
                        <Link href={`/compete/players/${pl.id}`} style={{ fontWeight: 600 }}>{pl.name}</Link>
                        {r.playerId === me?.id && <span className="cp-pill good" style={{ marginLeft: 8 }}>You</span>}
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 700 }}>{r.wins}</td>
                      <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }} className={r.diff >= 0 ? "" : "muted"}>
                        {r.diff > 0 ? `+${r.diff}` : r.diff}
                      </td>
                      <td style={{ textAlign: "center", color: r.move === "up" ? "var(--excellent)" : r.move === "down" ? "var(--poor)" : "var(--text-dim)" }} aria-label={`Moves ${r.move}`}>
                        {r.move === "up" ? "▲" : r.move === "down" ? "▼" : "–"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      </div>
      <div className="card" style={{ marginTop: 16, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div>
          <div className="section-title">Next ladder night</div>
          <div className="muted" style={{ fontSize: 14 }}>Wed 24 Dec · 18:00 · check-in 17:30</div>
        </div>
        <button className="btn btn-primary" type="button">I’m in</button>
      </div>
      <SampleDataNote />
    </div>
  );
}
