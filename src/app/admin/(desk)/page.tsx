"use client";

import Link from "next/link";
import { useState } from "react";
import { useDesk } from "../../../lib/competition/desk/store";
import { entryLabel, stepStatus } from "../../../lib/competition/desk/engine";
import { dismiss, flagDispute, resolveDispute } from "../../../lib/competition/desk/actions";
import { CallButton, CourtTile, DeskHead, EventStatusPill, MatchSheet, Section, StepBar, timeOf } from "../../../components/desk/ui";
import type { DeskMatch } from "../../../lib/competition/desk/types";

type Need = { key: string; tone: "bad" | "warn"; icon: string; title: string; sub: string; action: React.ReactNode };

export default function Today() {
  const { state, act } = useDesk();
  const [sheet, setSheet] = useState<DeskMatch | null>(null);
  const live = state.events.find((e) => e.status === "live");

  if (!live) return <BeforeEvent />;

  const ms = state.matches.filter((m) => m.eventId === live.id);
  const entries = state.entries.filter((e) => e.eventId === live.id);
  const courts = state.courts.filter((c) => live.courtIds.includes(c.id));
  const isEntry = (id: string) => state.entries.some((e) => e.id === id);
  const courtName = (id?: string) => state.courts.find((c) => c.id === id)?.name ?? "No court";
  const label = (m: DeskMatch) => `${entryLabel(state, m.teamA)} v ${entryLabel(state, m.teamB)}`;
  const run = `/admin/events/${live.id}/run`;

  const needs: Need[] = [];
  ms.filter((m) => m.disputed).forEach((m) =>
    needs.push({
      key: `dispute-${m.id}`,
      tone: "bad",
      icon: "!",
      title: `Score disputed on ${courtName(m.courtId)}`,
      sub: `${label(m)} · captains did not confirm`,
      action: (
        <button type="button" className="btn btn-sm btn-primary" onClick={() => setSheet(m)}>
          Review score
        </button>
      ),
    })
  );
  courts
    .filter((c) => c.scorer && c.scorerOnline === false)
    .forEach((c) =>
      needs.push({
        key: `offline-${c.id}`,
        tone: "bad",
        icon: "⚠",
        title: `${c.name} scorer offline`,
        sub: `${c.scorer}'s phone lost Wi-Fi. Rallies are saved on the phone and sync when it reconnects.`,
        action: (
          <Link href={`/score/${c.number}`} className="btn btn-sm">
            Score from desk
          </Link>
        ),
      })
    );
  ms.filter((m) => ["live", "warmup", "called"].includes(m.status) && m.courtId && !state.courts.find((c) => c.id === m.courtId)?.scorer).forEach((m) =>
    needs.push({
      key: `noscorer-${m.id}`,
      tone: "warn",
      icon: "◎",
      title: `${courtName(m.courtId)} has no scorer`,
      sub: label(m),
      action: (
        <button type="button" className="btn btn-sm" onClick={() => setSheet(m)}>
          Assign scorer
        </button>
      ),
    })
  );
  const reqs = state.requests ?? [];
  if (reqs.length) {
    const evId = reqs[0].eventId;
    needs.push({
      key: `requests-${reqs.map((r) => r.id).join()}`,
      tone: "warn",
      icon: "✚",
      title: `${reqs.length} ${reqs.length === 1 ? "entry" : "entries"} to approve`,
      sub: "Players entered themselves with an entry code.",
      action: (
        <Link href={`/admin/events/${evId}/players`} className="btn btn-sm">
          Review
        </Link>
      ),
    });
  }
  const absent = entries.filter((e) => !e.checkedIn && ms.some((m) => m.status !== "final" && (m.teamA === e.id || m.teamB === e.id)));
  if (absent.length)
    needs.push({
      key: `absent-${absent.map((e) => e.id).join()}`,
      tone: "warn",
      icon: "☺",
      title: `${absent.length} ${absent.length === 1 ? "team" : "teams"} not checked in`,
      sub: absent.map((e) => entryLabel(state, e.id)).join(", "),
      action: (
        <Link href={`${run}#checkin`} className="btn btn-sm">
          Check in
        </Link>
      ),
    });
  ms.filter((m) => m.status === "live" && m.games.length >= 3).forEach((m) =>
    needs.push({
      key: `long-${m.id}`,
      tone: "warn",
      icon: "◷",
      title: `${courtName(m.courtId)} is into game 3`,
      sub: `${label(m)} · the next match there may start late`,
      action: (
        <Link href={`/admin/events/${live.id}/schedule`} className="btn btn-sm">
          Adjust schedule
        </Link>
      ),
    })
  );
  state.screens
    .filter((t) => !t.online)
    .forEach((t) =>
      needs.push({
        key: `tv-${t.id}`,
        tone: "warn",
        icon: "▭",
        title: `${t.name} is offline`,
        sub: "Check the TV is on and connected to the venue Wi-Fi.",
        action: (
          <Link href="/admin/screens" className="btn btn-sm">
            Screens
          </Link>
        ),
      })
    );
  const unpaid = entries.filter((e) => !e.paid);
  if (unpaid.length)
    needs.push({
      key: `unpaid-${unpaid.map((e) => e.id).join()}`,
      tone: "warn",
      icon: "฿",
      title: `${unpaid.length} unpaid ${unpaid.length === 1 ? "entry" : "entries"}`,
      sub: unpaid.map((e) => entryLabel(state, e.id)).join(", "),
      action: (
        <Link href={`/admin/events/${live.id}/players`} className="btn btn-sm">
          Mark paid
        </Link>
      ),
    });
  const shown = needs.filter((n) => !state.dismissed.includes(n.key));

  const upNext = ms
    .filter((m) => m.status === "scheduled" && isEntry(m.teamA) && isEntry(m.teamB))
    .sort((a, b) => (a.startsAt || "9").localeCompare(b.startsAt || "9"))
    .slice(0, 6);

  const done = ms.filter((m) => m.status === "final").length;
  const liveNow = ms.filter((m) => m.status === "live").length;
  const checked = entries.filter((e) => e.checkedIn).length;
  const streams = ms.filter((m) => m.status === "live" && m.streaming).length;

  return (
    <div>
      <DeskHead
        eyebrow="Today"
        title={live.name}
        sub={`${live.divisions.length} divisions · ${entries.length} teams · ${courts.length} courts`}
        right={
          <>
            <EventStatusPill ev={live} />
            <Link href={run} className="btn btn-primary">
              Open Court Board
            </Link>
          </>
        }
      />
      <StepBar ev={live} />

      <div className="dk-grid2">
        <div>
          <Section title="Needs you now" right={<span className="cp-mono">{shown.length ? `${shown.length} item${shown.length > 1 ? "s" : ""}` : ""}</span>} />
          {shown.length ? (
            <div className="dk-needs">
              {shown.map((n) => (
                <div key={n.key} className={"dk-need " + n.tone}>
                  <span className="dk-need-icon" aria-hidden="true">{n.icon}</span>
                  <div className="dk-need-text">
                    <b>{n.title}</b>
                    <span>{n.sub}</span>
                  </div>
                  {n.action}
                  <button type="button" className="btn btn-sm btn-ghost" aria-label={`Dismiss: ${n.title}`} onClick={() => act("Dismissed alert", dismiss(n.key), { detail: n.title })}>
                    ✕
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="dk-allgood">All good. Nothing needs you right now.</div>
          )}

          <Section title="Courts at a glance" right={<Link href={run} className="cp-mono">Court Board →</Link>} />
          <div className="dk-courts">
            {courts.map((c) => (
              <CourtTile key={c.id} courtId={c.id} onOpen={setSheet} />
            ))}
          </div>
        </div>

        <div>
          <Section title="Up next" right={<Link href={`/admin/events/${live.id}/schedule`} className="cp-mono">Schedule →</Link>} />
          {upNext.length ? (
            upNext.map((m) => (
              <div key={m.id} className="dk-row">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="cp-mono">
                    {live.divisions.find((d) => d.id === m.divisionId)?.code} · {m.round} · {timeOf(m.startsAt)} · {courtName(m.courtId)}
                  </div>
                  <div style={{ fontWeight: 600, marginTop: 2 }}>{label(m)}</div>
                </div>
                <CallButton match={m} small />
              </div>
            ))
          ) : (
            <div className="dk-allgood">No matches waiting. Later rounds appear here once their teams are known.</div>
          )}

          <Section title="Event progress" />
          <div className="dk-stats" style={{ gridTemplateColumns: "repeat(2, 1fr)" }}>
            <div className="dk-stat"><div className="cp-mono">Matches played</div><div className="dk-stat-v">{done} / {ms.length}</div><div className="dk-stat-s">{liveNow} live now</div></div>
            <div className="dk-stat"><div className="cp-mono">Checked in</div><div className="dk-stat-v">{checked} / {entries.length}</div><div className="dk-stat-s">teams</div></div>
            <div className="dk-stat"><div className="cp-mono">Streams</div><div className="dk-stat-v">{streams}</div><div className="dk-stat-s">courts on YouTube</div></div>
            <div className="dk-stat"><div className="cp-mono">Draws public</div><div className="dk-stat-v">{live.drawsPublished.length} / {live.divisions.length}</div><div className="dk-stat-s">divisions</div></div>
          </div>

          <Section title="Shortcuts" />
          <div className="dk-shortcuts">
            <Link href={`/admin/events/${live.id}/players`} className="btn btn-sm">+ Add player</Link>
            <Link href={`/admin/players/import?event=${live.id}`} className="btn btn-sm">Import CSV</Link>
            <Link href={`/admin/events/${live.id}/draws`} className="btn btn-sm">Publish draw</Link>
            <Link href="/admin/screens" className="btn btn-sm">Screens &amp; stream</Link>
            <Link href={`/admin/events/${live.id}/run?print=qr`} className="btn btn-sm">Print referee QR sheet</Link>
            {ms.some((m) => m.status === "live") && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  const m = ms.find((x) => x.status === "live" && !x.disputed);
                  if (m) act("Score disputed (test)", flagDispute(m.id), { detail: label(m) });
                }}
              >
                Simulate a dispute
              </button>
            )}
          </div>
        </div>
      </div>

      {sheet && (
        <MatchSheet
          match={sheet}
          onClose={() => {
            if (sheet.disputed) act("Dispute reviewed", resolveDispute(sheet.id), { quiet: true });
            setSheet(null);
          }}
        />
      )}
    </div>
  );
}

function BeforeEvent() {
  const { state, live, loadSample } = useDesk();
  const upcoming = state.events.filter((e) => e.status === "draft" || e.status === "published").sort((a, b) => a.startDate.localeCompare(b.startDate));
  return (
    <div>
      <DeskHead
        eyebrow="Today"
        title="No event running today"
        sub="Here is how your next events are shaping up."
        right={<Link href="/admin/events/new" className="btn btn-primary">+ New event</Link>}
      />
      {upcoming.length === 0 && (
        <div className="dk-allgood" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span>No upcoming events. Create one, or copy a past event in two taps.</span>
          {live && state.events.length === 0 && (
            <button type="button" className="btn btn-sm" onClick={loadSample}>
              Load a sample event to try things out
            </button>
          )}
        </div>
      )}
      {upcoming.map((ev) => {
        const entries = state.entries.filter((e) => e.eventId === ev.id);
        const st = stepStatus(state, ev);
        return (
          <div key={ev.id} className="card" style={{ marginBottom: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: 18 }}>{ev.name}</div>
                <div className="muted" style={{ fontSize: 13.5 }}>{ev.startDate} · {entries.length} entries · {entries.filter((e) => !e.paid).length} unpaid · {st.players.warn ?? "partners all set"}</div>
              </div>
              <EventStatusPill ev={ev} />
            </div>
            <StepBar ev={ev} />
          </div>
        );
      })}
    </div>
  );
}
