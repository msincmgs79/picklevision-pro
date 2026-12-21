import { CourtCard, PageIntro, SampleDataNote, SectionHead } from "../../../components/competition/ui";
import { getCourts, matchOnCourt } from "../../../lib/competition/data";
import { loadCompetition } from "../../../lib/competition/load";

export default async function LiveCourts() {
  await loadCompetition();
  const rows = getCourts().map((c) => ({ c, ...matchOnCourt(c.id) }));
  const live = rows.filter((r) => r.now?.status === "live");
  const rest = rows.filter((r) => r.now?.status !== "live");
  return (
    <div>
      <PageIntro title="Live courts" sub="Scores update the moment the referee taps. Tap a court for the full match." />
      <div className="grid" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
        {live.map(({ now }) => (
          <CourtCard key={now!.id} m={now!} />
        ))}
      </div>
      <SectionHead title="Up next" />
      <div className="grid" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
        {rest.map(({ c, now, next }) => {
          const m = now ?? next;
          return m ? (
            <CourtCard key={c.id} m={m} />
          ) : (
            <div key={c.id} className="cp-court">
              <div className="cp-court-top">
                <span className="cp-mono" style={{ color: "var(--text)" }}>{c.name}</span>
                <span className="cp-pill">Free</span>
              </div>
              <div className="muted" style={{ fontSize: 14 }}>{c.nextLabel ?? "No match scheduled"}</div>
            </div>
          );
        })}
      </div>
      <SampleDataNote />
    </div>
  );
}
