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

  // DUPR club upload: one row per match with each player's DUPR ID and up to
  // five game scores. Forfeits are left out (DUPR doesn't rate them).
  const rated = done.filter((m) => !m.forfeit && m.games.length > 0);
  const pids = (entryId: string) => state.entries.find((e) => e.id === entryId)?.playerIds ?? [];
  const missingDupr = Array.from(new Set(rated.flatMap((m) => [...pids(m.teamA), ...pids(m.teamB)]))).filter((pid) => !state.players.find((p) => p.id === pid)?.duprId);

  function exportDupr() {
    const head = ["matchType", "scoreType", "event", "date", "location"];
    ["A", "B"].forEach((t) => [1, 2].forEach((n) => head.push(`player${t}${n}`, `player${t}${n}DuprId`)));
    [1, 2, 3, 4, 5].forEach((g) => head.push(`teamAGame${g}`, `teamBGame${g}`));
    const rows = [head];
    rated.forEach((m) => {
      const div = ev.divisions.find((d) => d.id === m.divisionId);
      const row = [div?.doubles === false ? "SINGLES" : "DOUBLES", m.format === "sideout11" ? "SIDEOUT" : "RALLY", `${ev.name} · ${div?.name ?? ""}`, m.startsAt.slice(0, 10), `${state.settings.name}, ${state.settings.city}`];
      [m.teamA, m.teamB].forEach((t) => {
        const ps = pids(t);
        [0, 1].forEach((i) => {
          const p = state.players.find((x) => x.id === ps[i]);
          row.push(p?.name ?? "", p?.duprId ?? "");
        });
      });
      [0, 1, 2, 3, 4].forEach((g) => row.push(m.games[g] ? String(m.games[g][0]) : "", m.games[g] ? String(m.games[g][1]) : ""));
      rows.push(row);
    });
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `${ev.name.replace(/\W+/g, "-")}-DUPR.csv`;
    a.click();
    notify(`DUPR file downloaded · ${rated.length} matches`);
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
        <button type="button" className="btn" onClick={exportDupr} disabled={!rated.length}>
          Download for DUPR
        </button>
        {ev.status !== "finished" ? (
          <button type="button" className="btn btn-primary" style={{ marginLeft: "auto" }} onClick={() => act("Event finished", setEventStatus(ev.id, "finished"), { detail: `${ev.name} · results published` })}>
            {remaining ? `Finish event (${remaining} not played)` : "Finish event and publish results"}
          </button>
        ) : (
          <span className="cp-pill good" style={{ marginLeft: "auto" }}>Results published</span>
        )}
      </div>

      {rated.length > 0 && (
        <div className={`dk-need${missingDupr.length ? " warn" : ""}`} style={{ marginTop: 14 }}>
          <span className="dk-need-icon">D</span>
          <div className="dk-need-text">
            <b>{missingDupr.length ? `${missingDupr.length} players have no DUPR ID` : "Ready for DUPR"}</b>
            <span>
              {missingDupr.length
                ? `${missingDupr.map((pid) => state.players.find((p) => p.id === pid)?.name).join(", ")}. Add their IDs on the Players page first, or DUPR will skip those matches.`
                : "Download for DUPR, then in your DUPR club go to Matches → Import Matches via CSV and upload the file."}
            </span>
          </div>
        </div>
      )}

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
