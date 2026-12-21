import Link from "next/link";
import { CourtCard, LiveDot, MatchRow, SampleDataNote, SectionHead } from "../../components/competition/ui";
import {
  getClub,
  getEvent,
  getMe,
  getSessions,
  liveMatches,
  nextMatchFor,
  teamLabel,
  timeOf,
  getCourt,
} from "../../lib/competition/data";
import { loadCompetition } from "../../lib/competition/load";

export default async function CompeteHome() {
  await loadCompetition();
  const club = getClub();
  const event = getEvent();
  const live = liveMatches();
  const me = getMe();
  const mine: ReturnType<typeof nextMatchFor> = me ? nextMatchFor(me.id) : { live: undefined, next: undefined };

  return (
    <div>
      <section className="cp-hero">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {live.length > 0 ? (
            <span className="cp-pill live">
              <LiveDot /> Live now
            </span>
          ) : (
            <span className="cp-pill">{event.dayLabel || "Competition"}</span>
          )}
          <span className="cp-mono">
            {live.length} of {club.courtCount} courts
          </span>
        </div>
        <h1>{event.name}</h1>
        <p className="muted">{live.length ? "Watch every court live, with the score on screen." : "Draws, order of play and live scores appear here as the event runs."}</p>
        <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
          <Link href="/compete/live" className="btn btn-primary">Watch live courts</Link>
          <Link href="/compete/draws" className="btn">Draws</Link>
          <Link href="/compete/schedule" className="btn">Order of play</Link>
          <Link href="/compete/join" className="btn">Enter with a code</Link>
        </div>
      </section>

      {(mine.live || mine.next) && (
        <>
          <SectionHead title="Your matches" href="/compete/me" linkLabel="My events" />
          <div className="cp-list">
            {mine.live && <MatchRow m={mine.live} mine />}
            {mine.next && (
              <div className="cp-row mine">
                <div className="cp-ct">{mine.next.courtId ? `CT ${getCourt(mine.next.courtId)?.number}` : "TBC"}</div>
                <div style={{ flex: 1 }}>
                  <div className="cp-mono">Up next · {timeOf(mine.next.startsAt)}</div>
                  <div style={{ fontWeight: 600 }}>
                    {teamLabel(mine.next.teamA)} <span className="muted">v</span> {teamLabel(mine.next.teamB)}
                  </div>
                </div>
                <span className="cp-pill good">You</span>
              </div>
            )}
          </div>
        </>
      )}

      {live.length > 0 && <SectionHead title="On court now" href="/compete/live" />}
      <div className="grid" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
        {live.map((m) => (
          <CourtCard key={m.id} m={m} />
        ))}
      </div>

      {getSessions().length > 0 && (
        <>
      <SectionHead title={`This week at ${club.shortName.replace(" Pickleball", "")}`} />
      <div className="cp-list">
        {getSessions().map((s) => (
          <div key={s.id} className="cp-row">
            <div className="cp-ct">{s.kind === "ladder" ? "LDR" : s.kind === "clinic" ? "CLN" : "OPEN"}</div>
            <div style={{ flex: 1, fontWeight: 600 }}>{s.title}</div>
            <span className="cp-mono" style={{ color: "var(--text)" }}>{s.when}</span>
          </div>
        ))}
      </div>
        </>
      )}

      <SectionHead title="For players, referees, organisers and venues" />
      <div className="cp-quick">
        <Link href="/compete/join">
          <span className="cp-quick-icon">✚</span>
          <span className="cp-quick-title">Enter a competition</span>
          <span className="cp-quick-sub">Type the entry code from the club</span>
        </Link>
        <Link href="/compete/score">
          <span className="cp-quick-icon">◉</span>
          <span className="cp-quick-title">Score a match</span>
          <span className="cp-quick-sub">Enter the code from the desk</span>
        </Link>
        <Link href="/admin">
          <span className="cp-quick-icon">▦</span>
          <span className="cp-quick-title">Director Desk</span>
          <span className="cp-quick-sub">Staff sign-in: events, players, courts</span>
        </Link>
        <Link href="/admin/screens">
          <span className="cp-quick-icon">▭</span>
          <span className="cp-quick-title">Venue TVs &amp; stream</span>
          <span className="cp-quick-sub">Court boards and score overlays</span>
        </Link>
        <Link href="/analysis">
          <span className="cp-quick-icon">✦</span>
          <span className="cp-quick-title">PickleVision AI</span>
          <span className="cp-quick-sub">Turn match video into coaching</span>
        </Link>
      </div>
      <SampleDataNote />
    </div>
  );
}
