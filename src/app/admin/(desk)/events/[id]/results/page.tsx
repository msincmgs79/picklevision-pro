"use client";

import { useState } from "react";
import { useDesk } from "../../../../../../lib/competition/desk/store";
import { entryLabel, matchWinner } from "../../../../../../lib/competition/desk/engine";
import { setEventStatus } from "../../../../../../lib/competition/desk/actions";
import { MatchSheet, Section } from "../../../../../../components/desk/ui";
import type { DeskMatch } from "../../../../../../lib/competition/desk/types";

// Step 6: check results, fix any score, finish the event and export to DUPR.
export default function Results({ params }: { params: { id: string } }) {
  const { state, act, notify } = useDesk();
  const ev = state.events.find((e) => e.id === params.id)!;
  const [sheet, setSheet] = useState<DeskMatch | null>(null);
  const ms = state.matches.filter((m) => m.eventId === ev.id);
  const done = ms.filter((m) => m.status === "final");
  const remaining = ms.length - done.length;

  function exportCsv() {
    const rows = [["Date", "Division", "Round", "Team A", "Team B", "Scores", "Winner"]];
    done.forEach((m) => {
      const w = matchWinner(m);
      rows.push([
        m.startsAt.slice(0, 10),
        ev.divisions.find((d) => d.id === m.divisionId)?.name ?? "",
        m.roundLabel,
        entryLabel(state, m.teamA),
        entryLabel(state, m.teamB),
        m.forfeit ? "Forfeit" : m.games.map((g) => g.join("-")).join(" "),
        w ? entryLabel(state, w === "A" ? m.teamA : m.teamB) : "",
      ]);
    });
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `${ev.name.replace(/\W+/g, "-")}-results.csv`;
    a.click();
    notify("Results downloaded");
  }

  const medals = ev.divisions.map((d) => {
    const final = ms.find((m) => m.divisionId === d.id && m.round === "F");
    const w = final && matchWinner(final);
    return { d, gold: w ? entryLabel(state, w === "A" ? final!.teamA : final!.teamB) : undefined, silver: w ? entryLabel(state, w === "A" ? final!.teamB : final!.teamA) : undefined };
  });

  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" className="btn" onClick={exportCsv} disabled={!done.length}>
          Download results (CSV)
        </button>
        <button type="button" className="btn" onClick={() => notify("DUPR sync switches on once DUPR partner access is approved. Use the CSV for now.")} disabled={!done.length}>
          Send to DUPR
        </button>
        {ev.status !== "finished" ? (
          <button type="button" className="btn btn-primary" style={{ marginLeft: "auto" }} onClick={() => act("Event finished", setEventStatus(ev.id, "finished"), { detail: `${ev.name} · results published` })}>
            {remaining ? `Finish event (${remaining} not played)` : "Finish event and publish results"}
          </button>
        ) : (
          <span className="cp-pill good" style={{ marginLeft: "auto" }}>Results published</span>
        )}
      </div>

      <Section title="Podium" />
      <div className="dk-grid3">
        {medals.map(({ d, gold, silver }) => (
          <div key={d.id} className="card" style={{ padding: 14 }}>
            <div className="cp-mono">{d.code}</div>
            <div style={{ fontWeight: 800, marginTop: 6 }}>🥇 {gold ?? "Final not played"}</div>
            {silver && <div className="muted" style={{ marginTop: 2 }}>🥈 {silver}</div>}
          </div>
        ))}
      </div>

      <Section title={`Results · ${done.length} of ${ms.length}`} />
      <div className="dk-table-wrap">
        <table className="dk-table">
          <thead>
            <tr>
              <th>Division</th>
              <th>Round</th>
              <th>Match</th>
              <th>Score</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {done.map((m) => {
              const w = matchWinner(m);
              return (
                <tr key={m.id}>
                  <td className="cp-mono" style={{ color: "var(--text)" }}>{ev.divisions.find((d) => d.id === m.divisionId)?.code}</td>
                  <td>{m.round}</td>
                  <td>
                    <span style={{ fontWeight: w === "A" ? 800 : 500 }}>{entryLabel(state, m.teamA)}</span>
                    <span className="muted"> v </span>
                    <span style={{ fontWeight: w === "B" ? 800 : 500 }}>{entryLabel(state, m.teamB)}</span>
                  </td>
                  <td style={{ fontVariantNumeric: "tabular-nums" }}>{m.forfeit ? "Forfeit" : m.games.map((g) => g.join("–")).join(", ")}</td>
                  <td style={{ textAlign: "right" }}>
                    <button type="button" className="btn btn-sm" onClick={() => setSheet(m)}>
                      Correct
                    </button>
                  </td>
                </tr>
              );
            })}
            {!done.length && (
              <tr>
                <td colSpan={5} className="muted">No finished matches yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {sheet && <MatchSheet match={sheet} onClose={() => setSheet(null)} />}
    </div>
  );
}
