import Link from "next/link";
import { MatchRow, PageIntro, SampleDataNote } from "../../../components/competition/ui";
import { dayOf, getMatches, getMe, matchesForPlayer, timeOf } from "../../../lib/competition/data";

const DAYS = [
  ["2026-12-20", "Sat 20 Dec"],
  ["2026-12-21", "Sun 21 Dec"],
] as const;

// Reads ?d= / ?day= filters, so render per request.
export const dynamic = "force-dynamic";

export default function Schedule({ searchParams }: { searchParams: { day?: string; mine?: string } }) {
  const day = DAYS.find(([d]) => d === searchParams.day)?.[0] ?? DAYS[0][0];
  const onlyMine = searchParams.mine === "1";
  const me = getMe();
  const mineIds = new Set(matchesForPlayer(me.id).map((m) => m.id));
  let ms = getMatches()
    .filter((m) => dayOf(m.startsAt) === day)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  if (onlyMine) ms = ms.filter((m) => mineIds.has(m.id));

  // Group into time slots: "09:00 · Round of 16"
  const slots = new Map<string, typeof ms>();
  for (const m of ms) {
    const k = `${timeOf(m.startsAt)} · ${m.roundLabel}`;
    slots.set(k, [...(slots.get(k) ?? []), m]);
  }
  const q = (o: Record<string, string>) => "/compete/schedule?" + new URLSearchParams({ day, ...(onlyMine ? { mine: "1" } : {}), ...o }).toString();

  return (
    <div style={{ maxWidth: 820 }}>
      <PageIntro title="Schedule" sub="Order of play by time slot. Courts can change on the day — this page always shows the latest." />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 18 }}>
        <div className="tabs">
          {DAYS.map(([d, label]) => (
            <Link key={d} href={q({ day: d })} className={"tab" + (d === day ? " active" : "")}>{label}</Link>
          ))}
        </div>
        <Link
          href={onlyMine ? `/compete/schedule?day=${day}` : `/compete/schedule?day=${day}&mine=1`}
          className={"chip" + (onlyMine ? " active" : "")}
          style={{ minHeight: 36, display: "inline-flex", alignItems: "center" }}
          aria-pressed={onlyMine}
        >
          ★ Only my matches
        </Link>
      </div>
      {slots.size === 0 && <div className="card muted">No matches {onlyMine ? "for you " : ""}on this day yet.</div>}
      {Array.from(slots.entries()).map(([slot, list]) => (
        <section key={slot} style={{ marginBottom: 20 }}>
          <div className="cp-mono" style={{ marginBottom: 8, color: "var(--text)" }}>{slot}</div>
          <div className="cp-list">
            {list.map((m) => (
              <MatchRow key={m.id} m={m} mine={mineIds.has(m.id)} />
            ))}
          </div>
        </section>
      ))}
      <SampleDataNote />
    </div>
  );
}
