"use client";

import Link from "next/link";
import { useState } from "react";
import { useDesk } from "../../../../lib/competition/desk/store";
import { mergePlayers, newClaimCode, unlinkPlayer, updatePlayer } from "../../../../lib/competition/desk/actions";
import { DeskHead, Modal, useInvitePlayers } from "../../../../components/desk/ui";
import { showCode, shortCode } from "../../../../lib/competition/desk/engine";
import type { DeskPlayer } from "../../../../lib/competition/desk/types";

// Club-wide player list: everyone who has entered any event.
export default function Players() {
  const { state, act } = useDesk();
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<DeskPlayer | null>(null);
  const [merge, setMerge] = useState("");

  const list = state.players
    .filter((p) => !q || [p.name, p.email, p.phone, p.duprId].some((x) => x?.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => a.name.localeCompare(b.name));
  const events = (pid: string) => state.entries.filter((e) => e.playerIds.includes(pid)).length;
  // Likely duplicates: same surname and first initial.
  const key = (p: DeskPlayer) => `${p.name[0]}|${p.name.split(" ").slice(-1)[0]}`.toLowerCase();
  const dupes = state.players.filter((p) => state.players.some((o) => o.id !== p.id && key(o) === key(p)));
  const unclaimed = state.players.filter((p) => !p.pvUserId && !p.invited && p.email);
  const invite = useInvitePlayers();

  return (
    <div>
      <DeskHead
        eyebrow="Players"
        title={`${state.players.length} players`}
        sub="Everyone who has played at your club. Players link their PickleVision account by signing in with the email you have, or by typing their claim code at Compete → Enter with a code."
        right={
          <>
            <button type="button" className="btn" disabled={!unclaimed.length} onClick={() => invite(unclaimed.map((p) => p.id))}>
              Invite {unclaimed.length} to PickleVision
            </button>
            <Link href="/admin/players/import" className="btn btn-primary">Import players</Link>
          </>
        }
      />
      {dupes.length > 0 && (
        <div className="dk-need warn" style={{ marginBottom: 14 }}>
          <span className="dk-need-icon">⧉</span>
          <div className="dk-need-text">
            <b>Possible duplicates</b>
            <span>{dupes.map((p) => p.name).join(", ")}. Open a player and use Merge.</span>
          </div>
        </div>
      )}
      <input className="cp-input" placeholder="Search name, email, phone or DUPR ID" aria-label="Search players" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 12, width: "100%", maxWidth: 420 }} />
      <div className="dk-table-wrap">
        <table className="dk-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>DUPR</th>
              <th>Contact</th>
              <th>Entries</th>
              <th>PickleVision</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id}>
                <td style={{ fontWeight: 600 }}>{p.name}</td>
                <td style={{ fontVariantNumeric: "tabular-nums" }}>{p.dupr?.toFixed(2) ?? "—"}{p.duprId ? <div className="cp-mono">{p.duprId}</div> : null}</td>
                <td className="muted" style={{ fontSize: 13 }}>{p.email ?? p.phone ?? "—"}</td>
                <td>{events(p.id)}</td>
                <td>
                  {p.pvUserId ? <span className="cp-pill good">Linked</span> : p.invited ? <span className="cp-pill">Invited</span> : <span className="muted">Not yet</span>}
                  {!p.pvUserId && p.claimCode && <div className="dk-code muted" title="Personal claim code">{showCode(p.claimCode)}</div>}
                </td>
                <td style={{ textAlign: "right" }}>
                  <button type="button" className="btn btn-sm" onClick={() => setEdit(p)}>Edit</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {edit && (
        <Modal
          title={edit.name}
          onClose={() => setEdit(null)}
          foot={
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                act("Updated player", updatePlayer(edit), { detail: edit.name });
                if (merge) act("Merged players", mergePlayers(edit.id, merge), { detail: `${state.players.find((x) => x.id === merge)?.name} → ${edit.name}` });
                setEdit(null);
                setMerge("");
              }}
            >
              Save
            </button>
          }
        >
          <div className="dk-form">
            {(
              [
                ["name", "Name"],
                ["email", "Email"],
                ["phone", "Phone / LINE"],
                ["duprId", "DUPR ID"],
              ] as const
            ).map(([k, l]) => (
              <div key={k} className="cp-field">
                <label htmlFor={`p-${k}`}>{l}</label>
                <input id={`p-${k}`} className="cp-input" value={edit[k] ?? ""} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />
              </div>
            ))}
            <div className="cp-field">
              <label htmlFor="p-dupr">DUPR rating</label>
              <input id="p-dupr" className="cp-input" inputMode="decimal" value={edit.dupr ?? ""} onChange={(e) => setEdit({ ...edit, dupr: parseFloat(e.target.value) || undefined })} />
            </div>
            <div className="cp-field">
              <label>PickleVision account</label>
              {edit.pvUserId ? (
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <span className="cp-pill good">Linked</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      act("Unlinked account", unlinkPlayer(edit.id), { detail: edit.name });
                      setEdit({ ...edit, pvUserId: undefined });
                    }}
                  >
                    Unlink (wrong person)
                  </button>
                </div>
              ) : (
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <span className="dk-bigcode" style={{ fontSize: 20, margin: 0 }}>{showCode(edit.claimCode) || "—"}</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      const code = shortCode();
                      act("New claim code", newClaimCode(edit.id, code), { detail: `${edit.name} · the old code stops working` });
                      setEdit({ ...edit, claimCode: code });
                    }}
                  >
                    New code
                  </button>
                  <span className="muted" style={{ fontSize: 13, flexBasis: "100%" }}>
                    Give this to the player. They sign in to PickleVision, open Compete → Enter with a code, and type it to link their account.
                  </span>
                </div>
              )}
            </div>
            <div className="cp-field">
              <label htmlFor="p-merge">Merge a duplicate into this player</label>
              <select id="p-merge" className="cp-input dk-select" value={merge} onChange={(e) => setMerge(e.target.value)}>
                <option value="">No</option>
                {state.players.filter((x) => x.id !== edit.id).map((x) => (
                  <option key={x.id} value={x.id}>{x.name}</option>
                ))}
              </select>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
