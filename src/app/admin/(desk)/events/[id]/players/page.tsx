"use client";

import Link from "next/link";
import { useState } from "react";
import { useDesk } from "../../../../../../lib/competition/desk/store";
import { entryLabel, entryRating, showCode, uid } from "../../../../../../lib/competition/desk/engine";
import { addPlayers, approveRequest, declineRequest, pairEntries, removeEntry, updateEntry } from "../../../../../../lib/competition/desk/actions";
import { useInvitePlayers, usePlayerAlert } from "../../../../../../components/desk/ui";
import type { DeskPlayer, Entry } from "../../../../../../lib/competition/desk/types";

// Step 2: who is playing. Problems first, then one table per division.
export default function EventPlayers({ params }: { params: { id: string } }) {
  const { state, act } = useDesk();
  const ev = state.events.find((e) => e.id === params.id)!;
  const entries = state.entries.filter((e) => e.eventId === ev.id);
  const [div, setDiv] = useState(ev.divisions[0]?.id ?? "");
  const [name, setName] = useState("");
  const [partner, setPartner] = useState("");
  const [dupr, setDupr] = useState("");
  const [q, setQ] = useState("");

  const division = ev.divisions.find((d) => d.id === div);
  const needPartner = entries.filter((e) => ev.divisions.find((d) => d.id === e.divisionId)?.doubles && e.playerIds.length < 2);
  const unpaid = entries.filter((e) => !e.paid);
  const unclaimed = Array.from(new Set(entries.flatMap((e) => e.playerIds))).filter((pid) => {
    const p = state.players.find((x) => x.id === pid);
    return p && !p.pvUserId && !p.invited && p.email;
  });
  const invite = useInvitePlayers();
  const requests = (state.requests ?? []).filter((r) => r.eventId === ev.id);
  const alertPlayers = usePlayerAlert();
  const [email, setEmail] = useState("");

  function findOrMake(n: string, rating?: number, em?: string): { player: DeskPlayer; isNew: boolean } {
    const existing = state.players.find((p) => p.name.toLowerCase() === n.trim().toLowerCase());
    if (existing) return { player: existing, isNew: false };
    return { player: { id: uid("pl"), name: n.trim(), dupr: rating, email: em }, isNew: true };
  }

  function add(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !division) return;
    const a = findOrMake(name, parseFloat(dupr) || undefined, email.trim() || undefined);
    const b = division.doubles && partner.trim() ? findOrMake(partner) : null;
    const entry: Entry = { id: uid("en"), eventId: ev.id, divisionId: division.id, playerIds: [a.player.id, ...(b ? [b.player.id] : [])], paid: false, checkedIn: false };
    const fresh = [a, b].filter((x): x is { player: DeskPlayer; isNew: boolean } => !!x && x.isNew).map((x) => x.player);
    act("Added entry", addPlayers(fresh, [entry]), { detail: `${division.code} · ${[a.player.name, b?.player.name].filter(Boolean).join(" / ")}` });
    setName("");
    setPartner("");
    setDupr("");
    setEmail("");
  }

  return (
    <div>
      {ev.divisions.length === 0 ? (
        <div className="dk-allgood">
          Add a division in <Link href={`/admin/events/${ev.id}`} style={{ color: "var(--primary)" }}>Setup</Link> first.
        </div>
      ) : (
        <>
          {requests.length > 0 && (
            <div className="card" style={{ marginBottom: 18, borderColor: "var(--primary)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
                <b>
                  {requests.length} {requests.length === 1 ? "entry" : "entries"} waiting for you to approve
                </b>
                <span className="muted" style={{ fontSize: 13 }}>Sent with entry code {showCode(ev.entryCode)}. They're linked to the player's PickleVision account.</span>
              </div>
              <div style={{ marginTop: 8 }}>
                {requests.map((r) => {
                  const d = ev.divisions.find((x) => x.id === r.divisionId);
                  const team = [r.name, r.partnerName].filter(Boolean).join(" / ");
                  return (
                    <div key={r.id} className="dk-request">
                      <div>
                        <b>{team}</b> <span className="cp-pill">{d?.code ?? "Division removed"}</span>
                        <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                          {[r.paidOnline ? `Paid online ฿${r.paidOnline.toLocaleString()}` : null, r.dupr ? `DUPR ${r.dupr.toFixed(2)}` : null, d?.doubles && !r.partnerName ? "Needs a partner" : null, r.note ? `“${r.note}”` : null].filter(Boolean).join(" · ") || "No notes"}
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button type="button" className="btn btn-sm btn-primary" disabled={!d} onClick={() => {
                            act("Approved entry", approveRequest(r.id), { detail: `${d?.code} · ${team}` });
                            alertPlayers({ kind: "approved", eventId: ev.id, userIds: [r.pvUserId] });
                          }}>
                          Approve
                        </button>
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => act("Declined entry", declineRequest(r.id), { detail: team })}>
                          Decline
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {(needPartner.length > 0 || unpaid.length > 0 || unclaimed.length > 0) && (
            <div className="dk-needs" style={{ marginBottom: 18 }}>
              {needPartner.length > 0 && (
                <div className="dk-need warn">
                  <span className="dk-need-icon">⚭</span>
                  <div className="dk-need-text">
                    <b>{needPartner.length} {needPartner.length === 1 ? "player needs" : "players need"} a partner</b>
                    <span>Pick a partner in the table below, or pair two solo players together.</span>
                  </div>
                </div>
              )}
              {unpaid.length > 0 && (
                <div className="dk-need warn">
                  <span className="dk-need-icon">฿</span>
                  <div className="dk-need-text">
                    <b>{unpaid.length} unpaid</b>
                    <span>Tap the Paid box when you take payment.</span>
                  </div>
                  <button type="button" className="btn btn-sm" onClick={() => act("Marked all paid", (s) => unpaid.reduce((acc, e) => updateEntry(e.id, { paid: true })(acc), s), { detail: `${unpaid.length} entries` })}>
                    Mark all paid
                  </button>
                </div>
              )}
              {unclaimed.length > 0 && (
                <div className="dk-need">
                  <span className="dk-need-icon">✉</span>
                  <div className="dk-need-text">
                    <b>{unclaimed.length} players not linked to PickleVision yet</b>
                    <span>Invite them. When they sign in with that email, their results link to their AI analysis automatically.</span>
                  </div>
                  <button type="button" className="btn btn-sm" onClick={() => invite(unclaimed)}>
                    Send invites
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="dk-grid2">
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
                <div className="dk-seg" role="tablist" aria-label="Division">
                  {ev.divisions.map((d) => (
                    <button key={d.id} type="button" className={d.id === div ? "on" : ""} onClick={() => setDiv(d.id)}>
                      {d.code} · {entries.filter((e) => e.divisionId === d.id).length}
                    </button>
                  ))}
                </div>
                <input className="cp-input" placeholder="Search players" aria-label="Search players" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 220, minHeight: 38 }} />
              </div>
              <DivisionTable eventId={ev.id} divisionId={div} filter={q} />
            </div>

            <div>
              <form className="card" onSubmit={add}>
                <div style={{ fontWeight: 800, marginBottom: 12 }}>Add an entry to {division?.code}</div>
                <div className="cp-field">
                  <label htmlFor="add-name">Player</label>
                  <input id="add-name" className="cp-input" list="known-players" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" />
                </div>
                {division?.doubles && (
                  <div className="cp-field" style={{ marginTop: 10 }}>
                    <label htmlFor="add-partner">Partner (optional)</label>
                    <input id="add-partner" className="cp-input" list="known-players" value={partner} onChange={(e) => setPartner(e.target.value)} placeholder="Leave blank if they need one" />
                  </div>
                )}
                <div className="cp-field" style={{ marginTop: 10 }}>
                  <label htmlFor="add-email">Player email (links their PickleVision account)</label>
                  <input id="add-email" type="email" className="cp-input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="optional" />
                </div>
                <div className="cp-field" style={{ marginTop: 10 }}>
                  <label htmlFor="add-dupr">DUPR (new players)</label>
                  <input id="add-dupr" className="cp-input" inputMode="decimal" value={dupr} onChange={(e) => setDupr(e.target.value)} placeholder="e.g. 3.45" />
                </div>
                <datalist id="known-players">
                  {state.players.map((p) => (
                    <option key={p.id} value={p.name} />
                  ))}
                </datalist>
                <button className="btn btn-primary" type="submit" style={{ marginTop: 14, width: "100%", justifyContent: "center" }} disabled={!name.trim()}>
                  Add entry
                </button>
              </form>
              <div className="card" style={{ marginTop: 14 }}>
                <div style={{ fontWeight: 800 }}>Have a list already?</div>
                <p className="muted" style={{ fontSize: 13.5, margin: "4px 0 10px" }}>Upload a CSV or Excel export from your sign-up form or Google Sheet.</p>
                <Link href={`/admin/players/import?event=${ev.id}`} className="btn">Import players</Link>
              </div>
              <div style={{ marginTop: 14, display: "flex", justifyContent: "flex-end" }}>
                <Link href={`/admin/events/${ev.id}/draws`} className="btn btn-primary">Next: draws →</Link>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function DivisionTable({ eventId, divisionId, filter }: { eventId: string; divisionId: string; filter: string }) {
  const { state, act } = useDesk();
  const ev = state.events.find((e) => e.id === eventId)!;
  const division = ev.divisions.find((d) => d.id === divisionId);
  const rows = state.entries
    .filter((e) => e.eventId === eventId && e.divisionId === divisionId)
    .filter((e) => !filter || entryLabel(state, e.id).toLowerCase().includes(filter.toLowerCase()) || e.playerIds.some((p) => state.players.find((x) => x.id === p)?.name.toLowerCase().includes(filter.toLowerCase())))
    .sort((a, b) => entryRating(state, b) - entryRating(state, a));
  const solos = rows.filter((e) => division?.doubles && e.playerIds.length < 2);
  if (!division) return null;
  if (!rows.length) return <div className="dk-allgood">No entries in {division.code} yet.</div>;
  return (
    <div className="dk-table-wrap">
      <table className="dk-table">
        <thead>
          <tr>
            <th>{division.doubles ? "Team" : "Player"}</th>
            <th>DUPR</th>
            <th>Paid</th>
            <th>Checked in</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => {
            const solo = division.doubles && e.playerIds.length < 2;
            const over = division.maxRating && e.playerIds.some((p) => (state.players.find((x) => x.id === p)?.dupr ?? 0) > division.maxRating!);
            return (
              <tr key={e.id} className={solo || over ? "flag" : ""}>
                <td>
                  <div style={{ fontWeight: 600 }}>{e.playerIds.map((p) => state.players.find((x) => x.id === p)?.name).join(" & ")}</div>
                  {solo && (
                    <select
                      className="cp-input dk-select"
                      aria-label="Pair with"
                      value=""
                      onChange={(ev2) => ev2.target.value && act("Paired players", pairEntries(e.id, ev2.target.value), { detail: entryLabel(state, e.id) })}
                      style={{ marginTop: 6, maxWidth: 240 }}
                    >
                      <option value="">Pair with…</option>
                      {solos
                        .filter((x) => x.id !== e.id)
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {state.players.find((p) => p.id === x.playerIds[0])?.name}
                          </option>
                        ))}
                    </select>
                  )}
                  {over && <div className="dk-issue">Rating above the {division.maxRating} limit</div>}
                </td>
                <td style={{ fontVariantNumeric: "tabular-nums" }}>{entryRating(state, e).toFixed(2)}</td>
                <td>
                  <label className="dk-check">
                    <input type="checkbox" checked={e.paid} onChange={() => act(e.paid ? "Marked unpaid" : "Marked paid", updateEntry(e.id, { paid: !e.paid }), { detail: entryLabel(state, e.id) })} />
                    <span className="sr-only">Paid</span>
                  </label>
                </td>
                <td>
                  <label className="dk-check">
                    <input type="checkbox" checked={e.checkedIn} onChange={() => act(e.checkedIn ? "Undid check-in" : "Checked in", updateEntry(e.id, { checkedIn: !e.checkedIn }), { detail: entryLabel(state, e.id) })} />
                    <span className="sr-only">Checked in</span>
                  </label>
                </td>
                <td style={{ textAlign: "right" }}>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => act("Removed entry", removeEntry(e.id), { detail: entryLabel(state, e.id) })}>
                    Remove
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
