"use client";

import Link from "next/link";
import { useState } from "react";
import { useDesk } from "../../../../../../lib/competition/desk/store";
import { entryLabel, isoAt, playersOf, scheduleClashes } from "../../../../../../lib/competition/desk/engine";
import { autoSchedule, moveMatch, publishSchedule } from "../../../../../../lib/competition/desk/actions";
import { MatchStatusPill, Section } from "../../../../../../components/desk/ui";
import type { DeskMatch } from "../../../../../../lib/competition/desk/types";

// Step 4: order of play. The app proposes it; the director drags to adjust.
export default function Schedule({ params }: { params: { id: string } }) {
  const { state, act } = useDesk();
  const ev = state.events.find((e) => e.id === params.id)!;
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [day, setDay] = useState(ev.startDate);

  const courts = state.courts.filter((c) => ev.courtIds.includes(c.id));
  const all = state.matches.filter((m) => m.eventId === ev.id);
  const days = Array.from(new Set(all.filter((m) => m.startsAt).map((m) => m.startsAt.slice(0, 10)))).sort();
  if (days.length && !days.includes(day)) days.unshift(day);
  const clashes = scheduleClashes(state, ev);
  const clashIds = new Set<string>();
  all.forEach((a) =>
    all.forEach((b) => {
      if (a === b || !a.startsAt || !b.startsAt || a.status === "final" || b.status === "final") return;
      if (Math.abs(new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()) >= ev.slotMinutes * 60000) return;
      const pa = [...playersOf(state, a.teamA), ...playersOf(state, a.teamB)];
      if ([...playersOf(state, b.teamA), ...playersOf(state, b.teamB)].some((p) => pa.includes(p))) clashIds.add(a.id);
    })
  );
  const unscheduled = all.filter((m) => !m.startsAt || !m.courtId);
  const onDay = (m: DeskMatch) => m.startsAt.slice(0, 10) === day;

  function dropOn(courtId: string) {
    const m = all.find((x) => x.id === dragId);
    if (!m) return;
    const c = state.courts.find((x) => x.id === courtId);
    const startsAt = m.startsAt || isoAt(day, ev.firstStart);
    act("Moved match", moveMatch(m.id, courtId, startsAt), { detail: `${entryLabel(state, m.teamA)} v ${entryLabel(state, m.teamB)} → ${c?.name}` });
    setDragId(null);
    setOver(null);
  }

  const card = (m: DeskMatch) => (
    <div
      key={m.id}
      className={"dk-sched-m" + (clashIds.has(m.id) ? " clash" : "") + (m.status === "final" ? " done" : "")}
      draggable={m.status === "scheduled"}
      onDragStart={() => setDragId(m.id)}
      onDragEnd={() => setDragId(null)}
    >
      <div style={{ display: "flex", justifyContent: "space-between", gap: 6, alignItems: "center" }}>
        {m.status === "scheduled" ? (
          <input
            type="time"
            className="cp-input"
            aria-label="Start time"
            value={m.startsAt ? m.startsAt.slice(11, 16) : ""}
            onChange={(e) => e.target.value && act("Changed time", moveMatch(m.id, m.courtId ?? courts[0]?.id, isoAt(day, e.target.value)), { detail: `${entryLabel(state, m.teamA)} v ${entryLabel(state, m.teamB)} → ${e.target.value}` })}
            style={{ minHeight: 30, padding: "2px 6px", width: 112, fontSize: 13 }}
          />
        ) : (
          <MatchStatusPill m={m} />
        )}
        <span className="cp-mono">{ev.divisions.find((d) => d.id === m.divisionId)?.code} · {m.round}</span>
      </div>
      <div style={{ fontWeight: 600, marginTop: 4 }}>{entryLabel(state, m.teamA)}</div>
      <div style={{ fontWeight: 600 }}>{entryLabel(state, m.teamB)}</div>
      {clashIds.has(m.id) && <div className="dk-issue bad">Player clash</div>}
    </div>
  );

  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
        <button type="button" className="btn btn-primary" onClick={() => act("Built order of play", autoSchedule(ev.id), { detail: `${ev.slotMinutes} min matches, ${ev.restMinutes} min rest, ${courts.length} courts` })}>
          Auto-build order of play
        </button>
        <button type="button" className="btn" onClick={() => act(ev.schedulePublished ? "Unpublished schedule" : "Published schedule", publishSchedule(ev.id, !ev.schedulePublished), { detail: ev.name })}>
          {ev.schedulePublished ? "Unpublish schedule" : "Publish schedule"}
        </button>
        {ev.schedulePublished && <span className="cp-pill good">Public</span>}
        {days.length > 1 && (
          <div className="dk-seg" style={{ marginLeft: "auto" }} role="tablist" aria-label="Day">
            {days.map((d) => (
              <button key={d} type="button" className={d === day ? "on" : ""} onClick={() => setDay(d)}>
                {new Date(d + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
        Auto-build puts every waiting match on the earliest free court, keeps {ev.restMinutes} minutes&rsquo; rest between a player&rsquo;s matches and never books a player on two courts. Drag a match to another court, or change its time.
      </p>

      {clashes.length > 0 && (
        <div className="dk-needs" style={{ marginBottom: 14 }}>
          {clashes.slice(0, 4).map((c) => (
            <div key={c} className="dk-need bad">
              <span className="dk-need-icon">!</span>
              <div className="dk-need-text"><b>{c}</b></div>
            </div>
          ))}
        </div>
      )}

      <div className="dk-sched" style={{ gridTemplateColumns: `repeat(${courts.length + (unscheduled.length ? 1 : 0)}, minmax(170px, 1fr))` }}>
        {unscheduled.length > 0 && (
          <div className="dk-sched-col">
            <div className="dk-sched-head" style={{ color: "var(--average)" }}>Not scheduled · {unscheduled.length}</div>
            {unscheduled.map(card)}
          </div>
        )}
        {courts.map((c) => (
          <div
            key={c.id}
            className={"dk-sched-col" + (over === c.id ? " over" : "")}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(c.id);
            }}
            onDragLeave={() => setOver(null)}
            onDrop={() => dropOn(c.id)}
          >
            <div className="dk-sched-head">{c.name}</div>
            {all
              .filter((m) => m.courtId === c.id && m.startsAt && onDay(m))
              .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
              .map(card)}
          </div>
        ))}
      </div>

      <Section title="" />
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <Link href={`/admin/events/${ev.id}/run`} className="btn btn-primary">Next: run the event →</Link>
      </div>
    </div>
  );
}
