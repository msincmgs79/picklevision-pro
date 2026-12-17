import { getClub, getLadderPools, getPlayer } from "../../../lib/competition/data";

export const metadata = { title: "Venue TV – session results" };

export default function TvResults() {
  const club = getClub();
  const pools = getLadderPools();
  return (
    <div className="tv">
      <div className="tv-head">
        <div style={{ display: "flex", alignItems: "center", gap: "1.2em" }}>
          <div className="cp-club-logo" style={{ width: "3.6em", height: "3.6em", fontSize: "1.4em" }}>{club.slug}</div>
          <div>
            <div className="tv-title">Ladder night results</div>
            <div className="cp-mono" style={{ fontSize: "1em", marginTop: "0.4em" }}>Wed 17 Dec · 20 players · 4 pools · 40 matches</div>
          </div>
        </div>
        <div style={{ display: "flex", gap: "2em", textAlign: "right" }}>
          <div><div style={{ fontSize: "2.4em", fontWeight: 900 }}>31 / 40</div><div className="cp-mono" style={{ fontSize: "0.9em" }}>AI predictions right</div></div>
          <div><div style={{ fontSize: "2.4em", fontWeight: 900 }}>38 shots</div><div className="cp-mono" style={{ fontSize: "0.9em" }}>Longest rally · CT 2</div></div>
        </div>
      </div>
      <div className="tv-grid" style={{ gridTemplateRows: "1fr" }}>
        {pools.map((pool) => (
          <div key={pool.name} className="tv-court" style={{ justifyContent: "flex-start", gap: "0.8em" }}>
            <div style={{ fontSize: "1.6em", fontWeight: 800 }}>{pool.name}</div>
            {pool.rows.map((r, i) => (
              <div key={r.playerId} className="tv-team" style={{ fontSize: "1.35em", borderTop: "1px solid var(--border)", paddingTop: "0.5em" }}>
                <span><span className="muted">{i + 1}</span>&nbsp; {getPlayer(r.playerId)?.name}</span>
                <span style={{ display: "flex", gap: "1em", alignItems: "center" }}>
                  <b>{r.wins}</b>
                  <span className="muted" style={{ minWidth: "2.4em", textAlign: "right" }}>{r.diff > 0 ? `+${r.diff}` : r.diff}</span>
                  <span style={{ color: r.move === "up" ? "var(--excellent)" : r.move === "down" ? "var(--poor)" : "var(--text-dim)", width: "1em" }}>
                    {r.move === "up" ? "▲" : r.move === "down" ? "▼" : "–"}
                  </span>
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="tv-foot" style={{ fontSize: "1.3em" }}>
        <span><b style={{ color: "var(--text)" }}>Next week</b> · Wed 24 Dec · 18:00 · check-in 17:30 &nbsp;·&nbsp; Your highlights are ready — scan for AI clips</span>
        <span style={{ fontWeight: 900, color: "var(--text)" }}>POWERED BY PICKLE<span style={{ color: "var(--primary)" }}>VISION</span></span>
      </div>
    </div>
  );
}
