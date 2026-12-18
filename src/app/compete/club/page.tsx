import Link from "next/link";
import { PageIntro, SampleDataNote, StatusPill } from "../../../components/competition/ui";
import {
  currentGame,
  divisionCode,
  finishedMatches,
  getCourt,
  getCourts,
  getEvent,
  getMatches,
  liveMatches,
  matchOnCourt,
  teamLabel,
  timeOf,
} from "../../../lib/competition/data";

export default function ClubDashboard() {
  const event = getEvent();
  const courts = getCourts();
  const live = liveMatches();
  const queue = getMatches()
    .filter((m) => m.status !== "final" && m.status !== "live")
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const offline = courts.filter((c) => c.scorer && c.scorerOnline === false);

  return (
    <div>
      <PageIntro
        eyebrow="Tournament director"
        title={`${event.name} · Day 1`}
        sub={`Sat 20 Dec · ${event.divisions.length} events · ${event.playerCount} players · ${courts.length} courts`}
        right={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link href="/compete/club/screens" className="btn">▭ Push to TV screens</Link>
            <button type="button" className="btn btn-primary">Publish QF draw</button>
          </div>
        }
      />

      <div className="grid" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
        <div className="stat"><div className="stat-label">Courts live</div><div className="stat-value">{live.length} / {courts.length}</div><div className="stat-trend muted">2 starting 10:40</div></div>
        <div className="stat"><div className="stat-label">Matches done</div><div className="stat-value">{finishedMatches().length} / {getMatches().length}</div><div className="stat-trend muted">On schedule (+4 min)</div></div>
        <div className="stat"><div className="stat-label">YouTube streams</div><div className="stat-value">{live.filter((m) => m.streaming).length}</div><div className="stat-trend muted">412 watching</div></div>
        <div className="stat"><div className="stat-label">Checked in</div><div className="stat-value">59 / 64</div><div className="stat-trend muted">5 not here yet</div></div>
      </div>

      {offline.map((c) => (
        <div key={c.id} className="cp-alert" style={{ marginTop: 16 }} role="status">
          <span style={{ color: "var(--average)", fontSize: 18 }}>⚠</span>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700 }}>{c.name} scorer offline</div>
            <div className="muted" style={{ fontSize: 14 }}>
              2 rallies queued on the phone, will sync when Wi-Fi returns. Overlay is showing the last synced score.
            </div>
          </div>
          <Link href={`/score/${c.number}`} className="btn btn-sm">Open scorer</Link>
        </div>
      ))}

      <div className="cp-section-head"><h2 className="section-title">Courts</h2></div>
      <div className="cp-courts-grid">
        {courts.map((c) => {
          const { now, next } = matchOnCourt(c.id);
          const [a, b] = now ? currentGame(now) : [0, 0];
          return (
            <div key={c.id} className="cp-court">
              <div className="cp-court-top">
                <b>{c.name}</b>
                {now ? <StatusPill m={now} /> : <span className="cp-pill">Free</span>}
              </div>
              {now ? (
                <>
                  <div className="cp-team"><span className="cp-team-name"><span>{teamLabel(now.teamA)}</span></span>{now.status === "live" && <b>{a}</b>}</div>
                  <div className="cp-team"><span className="cp-team-name"><span>{teamLabel(now.teamB)}</span></span>{now.status === "live" && <b>{b}</b>}</div>
                </>
              ) : (
                <div className="muted" style={{ fontSize: 13.5, minHeight: 50 }}>
                  {next ? `Next: ${teamLabel(next.teamA)} v ${teamLabel(next.teamB)}` : c.nextLabel ?? "Open play"}
                </div>
              )}
              <div className="cp-mono" style={{ marginTop: 8, display: "flex", justifyContent: "space-between", gap: 6 }}>
                <span style={{ color: c.scorer && c.scorerOnline === false ? "var(--poor)" : undefined }}>
                  {c.scorer ? (c.scorerOnline === false ? "Scorer offline" : `Scorer: ${c.scorer}`) : "No scorer"}
                </span>
                <span>{now?.streaming ? "Stream on" : c.hasCamera ? "Camera ok" : "No camera"}</span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="cp-section-head"><h2 className="section-title">Match queue</h2></div>
      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        <table>
          <thead>
            <tr><th>Event</th><th>Match</th><th>Time</th><th>Court</th><th>Status</th><th /></tr>
          </thead>
          <tbody>
            {queue.map((m) => (
              <tr key={m.id}>
                <td className="cp-mono" style={{ color: "var(--text)" }}>{divisionCode(m.divisionId)} · {m.round}</td>
                <td style={{ fontWeight: 600 }}>{teamLabel(m.teamA)} v {teamLabel(m.teamB)}</td>
                <td>{timeOf(m.startsAt)}</td>
                <td>
                  <label className="sr-only" htmlFor={`ct-${m.id}`}>Court for {teamLabel(m.teamA)} v {teamLabel(m.teamB)}</label>
                  <select id={`ct-${m.id}`} className="cp-input" style={{ minHeight: 36, padding: "6px 8px", width: 110 }} defaultValue={m.courtId ?? ""}>
                    <option value="">TBC</option>
                    {courts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </td>
                <td><StatusPill m={m} /></td>
                <td><button type="button" className="btn btn-sm">Edit</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <SampleDataNote />
    </div>
  );
}
