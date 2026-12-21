"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import QRCode from "qrcode";
import { useDesk } from "../../../../../../lib/competition/desk/store";
import { entryLabel } from "../../../../../../lib/competition/desk/engine";
import { resolveDispute, setMatchStatus, setStreaming, updateEntry } from "../../../../../../lib/competition/desk/actions";
import { CallButton, CourtTile, MatchSheet, MatchStatusPill, Modal, Section, timeOf } from "../../../../../../components/desk/ui";
import type { DeskMatch } from "../../../../../../lib/competition/desk/types";

// Step 5: the Court Board, for event day on a tablet at the desk.
function Board({ id }: { id: string }) {
  const { state, act } = useDesk();
  const params = useSearchParams();
  const ev = state.events.find((e) => e.id === id)!;
  const [sheet, setSheet] = useState<DeskMatch | null>(null);
  const [printing, setPrinting] = useState(params?.get("print") === "qr");
  const [q, setQ] = useState("");

  const courts = state.courts.filter((c) => ev.courtIds.includes(c.id));
  const ms = state.matches.filter((m) => m.eventId === ev.id);
  const isEntry = (x: string) => state.entries.some((e) => e.id === x);
  const label = (m: DeskMatch) => `${entryLabel(state, m.teamA)} v ${entryLabel(state, m.teamB)}`;
  const courtName = (cid?: string) => state.courts.find((c) => c.id === cid)?.name ?? "—";
  const code = (m: DeskMatch) => ev.divisions.find((d) => d.id === m.divisionId)?.code;

  const ready = ms.filter((m) => m.status === "scheduled" && isEntry(m.teamA) && isEntry(m.teamB)).sort((a, b) => (a.startsAt || "9").localeCompare(b.startsAt || "9"));
  const waiting = ms.filter((m) => m.status === "scheduled" && !(isEntry(m.teamA) && isEntry(m.teamB)));
  const onCourt = ms.filter((m) => ["called", "warmup", "live"].includes(m.status)).sort((a, b) => courtName(a.courtId).localeCompare(courtName(b.courtId), undefined, { numeric: true }));
  const entries = state.entries.filter((e) => e.eventId === ev.id);
  const toCheck = entries
    .filter((e) => !q || entryLabel(state, e.id).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(a.checkedIn) - Number(b.checkedIn));

  return (
    <div>
      <div className="dk-stats" style={{ marginBottom: 6 }}>
        <div className="dk-stat"><div className="cp-mono">On court</div><div className="dk-stat-v">{onCourt.length} / {courts.length}</div><div className="dk-stat-s">{ms.filter((m) => m.status === "live").length} live</div></div>
        <div className="dk-stat"><div className="cp-mono">Ready to call</div><div className="dk-stat-v">{ready.length}</div><div className="dk-stat-s">{waiting.length} waiting on results</div></div>
        <div className="dk-stat"><div className="cp-mono">Played</div><div className="dk-stat-v">{ms.filter((m) => m.status === "final").length} / {ms.length}</div><div className="dk-stat-s">matches</div></div>
        <div className="dk-stat"><div className="cp-mono">Checked in</div><div className="dk-stat-v">{entries.filter((e) => e.checkedIn).length} / {entries.length}</div><div className="dk-stat-s">teams</div></div>
      </div>

      <Section title="Courts" right={<button type="button" className="btn btn-sm" onClick={() => setPrinting(true)}>Print referee QR sheet</button>} />
      <div className="dk-courts">
        {courts.map((c) => (
          <CourtTile key={c.id} courtId={c.id} onOpen={setSheet} />
        ))}
      </div>

      <div className="dk-grid2" style={{ marginTop: 6 }}>
        <div>
          <Section title={`Ready to call · ${ready.length}`} />
          {ready.length === 0 && <div className="dk-allgood">No matches waiting. The next round fills in as results come in.</div>}
          {ready.map((m) => (
            <div key={m.id} className="dk-row">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="cp-mono">{code(m)} · {m.round} · planned {timeOf(m.startsAt)} {m.courtId ? `· ${courtName(m.courtId)}` : ""}</div>
                <div style={{ fontWeight: 600, marginTop: 2 }}>{label(m)}</div>
                {[m.teamA, m.teamB].some((t) => !state.entries.find((e) => e.id === t)?.checkedIn) && <div className="dk-issue">Not everyone is checked in</div>}
              </div>
              <CallButton match={m} small />
            </div>
          ))}

          <Section title={`On court · ${onCourt.length}`} />
          {onCourt.map((m) => (
            <div key={m.id} className="dk-row">
              <div className="cp-ct" style={{ minWidth: 44 }}>{courtName(m.courtId).replace("Court ", "CT ")}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <MatchStatusPill m={m} />
                  <span className="cp-mono">{code(m)} · {m.round}{m.refCode ? ` · code ${m.refCode}` : ""}</span>
                </div>
                <div style={{ fontWeight: 600, marginTop: 3 }}>{label(m)}</div>
                {m.status === "live" && <div className="cp-mono" style={{ color: "var(--text)" }}>{m.games.map((g) => g.join("–")).join(", ")}</div>}
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                {m.status !== "live" && (
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => act("Match started", setMatchStatus(m.id, "live"), { detail: `${courtName(m.courtId)} · ${label(m)}` })}>
                    Start
                  </button>
                )}
                {state.courts.find((c) => c.id === m.courtId)?.hasCamera && (
                  <button type="button" className="btn btn-sm" onClick={() => act(m.streaming ? "Stream stopped" : "Stream started", setStreaming(m.id, !m.streaming), { detail: courtName(m.courtId) })}>
                    {m.streaming ? "■ Stop stream" : "▶ Stream"}
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={() => setSheet(m)}>
                  {m.disputed ? "Review" : "Manage"}
                </button>
              </div>
            </div>
          ))}
        </div>

        <div id="checkin">
          <Section title="Check-in" right={<span className="cp-mono">{entries.filter((e) => !e.checkedIn).length} to go</span>} />
          <input className="cp-input" placeholder="Find a player or team" aria-label="Find a player or team" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 10, width: "100%" }} />
          <div className="dk-table-wrap" style={{ maxHeight: 460, overflowY: "auto" }}>
            <table className="dk-table">
              <tbody>
                {toCheck.map((e) => (
                  <tr key={e.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{entryLabel(state, e.id)}</div>
                      <div className="cp-mono">{ev.divisions.find((d) => d.id === e.divisionId)?.code}{e.paid ? "" : " · unpaid"}</div>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <button
                        type="button"
                        className={"btn btn-sm" + (e.checkedIn ? "" : " btn-primary")}
                        onClick={() => act(e.checkedIn ? "Undid check-in" : "Checked in", updateEntry(e.id, { checkedIn: !e.checkedIn }), { detail: entryLabel(state, e.id) })}
                        style={{ minWidth: 100, justifyContent: "center" }}
                      >
                        {e.checkedIn ? "✓ Here" : "Check in"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
      {printing && <QrSheet matches={onCourt} onClose={() => setPrinting(false)} />}
    </div>
  );
}

function QrSheet({ matches, onClose }: { matches: DeskMatch[]; onClose: () => void }) {
  const { state } = useDesk();
  const [imgs, setImgs] = useState<Record<string, string>>({});
  const courts = state.courts;
  useEffect(() => {
    matches.forEach((m) => {
      const c = courts.find((x) => x.id === m.courtId);
      if (!c) return;
      QRCode.toDataURL(`${location.origin}/score/${c.number}?code=${m.refCode ?? ""}`, { margin: 1, width: 240 }).then((src) => setImgs((p) => ({ ...p, [m.id]: src })));
    });
  }, [matches, courts]);
  return (
    <Modal
      title="Referee QR sheet"
      sub="One card per court with a match on it. Print and leave at the court, or show on your phone."
      onClose={onClose}
      foot={
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>
          Print
        </button>
      }
    >
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 12 }}>
        {matches.map((m) => {
          const c = courts.find((x) => x.id === m.courtId);
          return (
            <div key={m.id} style={{ textAlign: "center", border: "1px solid var(--border)", borderRadius: 10, padding: 10 }}>
              <div style={{ fontWeight: 800 }}>{c?.name}</div>
              {imgs[m.id] ? <img src={imgs[m.id]} alt={`QR for ${c?.name}`} style={{ width: "100%", background: "#fff", borderRadius: 8, padding: 4 }} /> : null}
              <div className="cp-mono" style={{ color: "var(--primary)", fontSize: 14 }}>{m.refCode ?? "no code"}</div>
            </div>
          );
        })}
        {matches.length === 0 && <div className="muted">No matches on court right now.</div>}
      </div>
    </Modal>
  );
}

export default function Page({ params }: { params: { id: string } }) {
  return (
    <Suspense fallback={null}>
      <Board id={params.id} />
    </Suspense>
  );
}
