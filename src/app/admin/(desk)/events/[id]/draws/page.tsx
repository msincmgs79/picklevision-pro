"use client";

import Link from "next/link";
import { useState } from "react";
import { useDesk } from "../../../../../../lib/competition/desk/store";
import { autoSeed, entryLabel, entryRating, matchWinner } from "../../../../../../lib/competition/desk/engine";
import { makeDraw, publishDraw, setSeeds } from "../../../../../../lib/competition/desk/actions";
import { DRAW_LABEL, FORMAT_LABEL } from "../../../../../../components/desk/EventForm";
import { Section } from "../../../../../../components/desk/ui";
import type { DeskMatch } from "../../../../../../lib/competition/desk/types";

const ROUND_ORDER = ["R64", "R32", "R16", "QF", "SF", "F"];

// Step 3: seed, preview, publish. Publishing puts the draw on the public pages and TVs.
export default function Draws({ params }: { params: { id: string } }) {
  const { state, act } = useDesk();
  const ev = state.events.find((e) => e.id === params.id)!;
  const [divId, setDivId] = useState(ev.divisions[0]?.id ?? "");
  const div = ev.divisions.find((d) => d.id === divId);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  if (!div) return <div className="dk-allgood">Add a division in Setup first.</div>;

  const entries = state.entries
    .filter((e) => e.eventId === ev.id && e.divisionId === div.id && e.playerIds.length === (div.doubles ? 2 : 1))
    .sort((a, b) => (a.seed ?? 999) - (b.seed ?? 999) || entryRating(state, b) - entryRating(state, a));
  const matches = state.matches.filter((m) => m.eventId === ev.id && m.divisionId === div.id);
  const played = matches.some((m) => m.status !== "scheduled");
  const published = ev.drawsPublished.includes(div.id);

  function drop(targetId: string) {
    if (!dragId || dragId === targetId) return;
    const ids = entries.map((e) => e.id).filter((x) => x !== dragId);
    ids.splice(ids.indexOf(targetId), 0, dragId);
    act("Changed seeds", setSeeds(ids), { detail: div!.code });
    setDragId(null);
    setOverId(null);
  }
  const move = (id: string, dir: -1 | 1) => {
    const ids = entries.map((e) => e.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    act("Changed seeds", setSeeds(ids), { detail: div!.code });
  };

  return (
    <div>
      <div className="dk-seg" role="tablist" aria-label="Division" style={{ marginBottom: 14 }}>
        {ev.divisions.map((d) => (
          <button key={d.id} type="button" className={d.id === divId ? "on" : ""} onClick={() => setDivId(d.id)}>
            {d.code} {ev.drawsPublished.includes(d.id) ? "✓" : ""}
          </button>
        ))}
      </div>

      <div className="dk-grid2" style={{ gridTemplateColumns: "minmax(260px, 340px) 1fr" }}>
        <div>
          <Section
            title={`Seeds · ${entries.length} ${div.doubles ? "teams" : "players"}`}
            right={
              <button type="button" className="btn btn-sm" disabled={played} onClick={() => act("Auto-seeded by DUPR", setSeeds(autoSeed(state, entries).map((e) => e.id)), { detail: div.code })}>
                Auto-seed by DUPR
              </button>
            }
          />
          <p className="muted" style={{ fontSize: 12.5, marginBottom: 8 }}>{played ? "Seeds are locked once play starts." : "Drag to change the order, or use the arrows."}</p>
          {entries.map((e, i) => (
            <div
              key={e.id}
              className={"dk-seed" + (dragId === e.id ? " drag" : "") + (overId === e.id ? " over" : "")}
              draggable={!played}
              onDragStart={() => setDragId(e.id)}
              onDragOver={(ev2) => {
                ev2.preventDefault();
                setOverId(e.id);
              }}
              onDragLeave={() => setOverId(null)}
              onDrop={() => drop(e.id)}
              onDragEnd={() => {
                setDragId(null);
                setOverId(null);
              }}
            >
              <span className="dk-seed-n">{i + 1}</span>
              <span style={{ flex: 1, fontWeight: 600, fontSize: 14 }}>{entryLabel(state, e.id)}</span>
              <span className="cp-mono">{entryRating(state, e).toFixed(2)}</span>
              {!played && (
                <span style={{ display: "flex", flexDirection: "column" }}>
                  <button type="button" className="btn-ghost" style={{ border: "none", color: "var(--text-muted)", padding: 0, lineHeight: 1 }} aria-label="Move up" onClick={() => move(e.id, -1)}>▲</button>
                  <button type="button" className="btn-ghost" style={{ border: "none", color: "var(--text-muted)", padding: 0, lineHeight: 1 }} aria-label="Move down" onClick={() => move(e.id, 1)}>▼</button>
                </span>
              )}
            </div>
          ))}
          {entries.length < 2 && <div className="dk-allgood">Need at least 2 complete entries to make a draw.</div>}
        </div>

        <div>
          <Section
            title={`${DRAW_LABEL[div.drawType]} · ${FORMAT_LABEL[div.format]}${div.bestOf === 3 ? ", best of 3" : ""}`}
            right={
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={played || entries.length < 2}
                  title={played ? "Play has started in this division" : undefined}
                  onClick={() => act(matches.length ? "Redrew bracket" : "Made draw", makeDraw(ev.id, div.id), { detail: div.code })}
                >
                  {matches.length ? "Redo draw" : "Make draw"}
                </button>
                <button
                  type="button"
                  className={"btn btn-sm" + (published ? "" : " btn-primary")}
                  disabled={!matches.length}
                  onClick={() => act(published ? "Unpublished draw" : "Published draw", publishDraw(ev.id, div.id, !published), { detail: `${div.code}${published ? "" : " · now on the public site and TVs"}` })}
                >
                  {published ? "Unpublish" : "Publish draw"}
                </button>
              </div>
            }
          />
          {published ? (
            <p className="muted" style={{ fontSize: 13, marginBottom: 10 }}>
              <span className="cp-pill good">Public</span> Fans see this draw at Compete → Draws and on the venue TVs.
            </p>
          ) : (
            <p className="muted" style={{ fontSize: 13, marginBottom: 10 }}>Only staff can see this draw until you publish it.</p>
          )}
          {matches.length ? <DrawView matches={matches} /> : <div className="dk-allgood">Set the seeds, then press Make draw to preview it here.</div>}
          <div style={{ marginTop: 16, display: "flex", justifyContent: "flex-end" }}>
            <Link href={`/admin/events/${ev.id}/schedule`} className="btn btn-primary">Next: schedule →</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function DrawView({ matches }: { matches: DeskMatch[] }) {
  const { state } = useDesk();
  const pools = Array.from(new Set(matches.filter((m) => m.pool).map((m) => m.pool!)));
  const ko = matches.filter((m) => !m.pool);
  const rounds = Array.from(new Set(ko.map((m) => m.round))).sort((a, b) => ROUND_ORDER.indexOf(a) - ROUND_ORDER.indexOf(b));
  const team = (m: DeskMatch, side: "A" | "B") => {
    const id = side === "A" ? m.teamA : m.teamB;
    const isEntry = state.entries.some((e) => e.id === id);
    const w = matchWinner(m);
    return (
      <div className={"dk-bm-t" + (w === side ? " win" : "") + (isEntry ? "" : " tbd")}>
        <span>{entryLabel(state, id)}</span>
        <span>{m.games.map((g) => (side === "A" ? g[0] : g[1])).join(" ")}</span>
      </div>
    );
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {pools.length > 0 && (
        <div className="dk-grid3">
          {pools.map((p) => {
            const ms = matches.filter((m) => m.pool === p);
            const ids = Array.from(new Set(ms.flatMap((m) => [m.teamA, m.teamB])));
            return (
              <div key={p} className="card" style={{ padding: 14 }}>
                <div style={{ fontWeight: 800, marginBottom: 8 }}>{p}</div>
                {ids.map((id) => (
                  <div key={id} style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, padding: "4px 0" }}>
                    <span>{entryLabel(state, id)}</span>
                    <span className="cp-mono">{ms.filter((m) => (m.teamA === id && matchWinner(m) === "A") || (m.teamB === id && matchWinner(m) === "B")).length} W</span>
                  </div>
                ))}
                <div className="cp-mono" style={{ marginTop: 8 }}>{ms.length} matches</div>
              </div>
            );
          })}
        </div>
      )}
      {rounds.length > 0 && (
        <div className="dk-bracket">
          {rounds.map((r) => (
            <div key={r} className="dk-round">
              <div className="cp-mono">{ko.find((m) => m.round === r)?.roundLabel}</div>
              {ko
                .filter((m) => m.round === r)
                .map((m) => (
                  <div key={m.id} className="dk-bm">
                    {team(m, "A")}
                    {team(m, "B")}
                  </div>
                ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
