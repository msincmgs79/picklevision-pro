"use client";

import { useState } from "react";
import { useDesk } from "../../../../lib/competition/desk/store";
import { inviteStaff, removeStaff, setStaffRole } from "../../../../lib/competition/desk/actions";
import { DeskHead, Section } from "../../../../components/desk/ui";
import type { StaffRole } from "../../../../lib/competition/desk/types";

const ROLES: { v: StaffRole; l: string; can: string }[] = [
  { v: "owner", l: "Owner", can: "Everything, including staff, branding and billing" },
  { v: "admin", l: "Admin", can: "Everything except billing" },
  { v: "td", l: "Tournament director", can: "Events, players, draws, schedule, results, screens" },
  { v: "desk", l: "Desk", can: "Check-in, call matches, referee codes, paper scores" },
  { v: "referee", l: "Referee", can: "Scores the matches they are given" },
];

export default function Staff() {
  const { state, act, roleLabel, who, live, clubId, notify } = useDesk();
  const [busy, setBusy] = useState(false);

  // Live mode: the account and its club role change on the server first.
  async function server(action: "invite" | "role" | "remove", email: string, r?: StaffRole, n?: string) {
    if (!live) return true;
    const res = await fetch("/api/admin/staff", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, clubId, email, role: r, name: n }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) notify(j.error || "Could not update staff.");
    return res.ok;
  }
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<StaffRole>("td");
  const [q, setQ] = useState("");
  const owners = state.staff.filter((s) => s.role === "owner").length;
  const log = state.audit.filter((a) => !q || `${a.who} ${a.what} ${a.detail ?? ""}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div>
      <DeskHead eyebrow="Staff & activity" title="Who can run your events" sub="Staff are invited by email. Nobody can make themselves staff." />
      {roleLabel === "Super admin" && (
        <div className="dk-need" style={{ marginBottom: 14, borderColor: "rgba(163, 230, 53, 0.5)" }}>
          <span className="dk-need-icon" style={{ color: "var(--primary)" }}>★</span>
          <div className="dk-need-text">
            <b>{who} · Super admin</b>
            <span>Full rights at every club, always. Set on the platform, so no club owner or admin can change or remove it.</span>
          </div>
        </div>
      )}
      <div className="dk-grid2">
        <div>
          <div className="dk-table-wrap">
            <table className="dk-table">
              <thead>
                <tr><th>Name</th><th>Role</th><th>Status</th><th /></tr>
              </thead>
              <tbody>
                {state.staff.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{s.name}</div>
                      <div className="muted" style={{ fontSize: 12.5 }}>{s.email}</div>
                    </td>
                    <td>
                      <select
                        className="cp-input dk-select"
                        aria-label={`Role for ${s.name}`}
                        value={s.role}
                        disabled={s.role === "owner" && owners === 1}
                        onChange={async (e) => {
                          const r = e.target.value as StaffRole;
                          if (await server("role", s.email, r, s.name)) act("Changed role", setStaffRole(s.id, r), { detail: `${s.name} → ${ROLES.find((x) => x.v === r)?.l}`, noUndo: live });
                        }}
                      >
                        {ROLES.filter((r) => r.v !== "owner" || s.role === "owner").map((r) => (
                          <option key={r.v} value={r.v}>{r.l}</option>
                        ))}
                      </select>
                    </td>
                    <td>{s.status === "active" ? <span className="cp-pill good">Active</span> : <span className="cp-pill warn">Invited</span>}</td>
                    <td style={{ textAlign: "right" }}>
                      {!(s.role === "owner" && owners === 1) && (
                        <button type="button" className="btn btn-sm btn-ghost" onClick={async () => {
                          if (await server("remove", s.email)) act("Removed staff", removeStaff(s.id), { detail: s.name, noUndo: live });
                        }}>Remove</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Section title="Activity" right={<input className="cp-input" placeholder="Filter" aria-label="Filter activity" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 200, minHeight: 36 }} />} />
          <p className="muted" style={{ fontSize: 12.5, marginBottom: 8 }}>Every score correction, forfeit, publish and role change, with who did it.</p>
          <div className="dk-table-wrap" style={{ maxHeight: 420, overflowY: "auto" }}>
            <table className="dk-table">
              <tbody>
                {log.map((a) => (
                  <tr key={a.id}>
                    <td className="cp-mono" style={{ whiteSpace: "nowrap" }}>{new Date(a.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                    <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{a.who}</td>
                    <td>{a.what}{a.detail ? <span className="muted"> · {a.detail}</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <form
            className="card"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim() || !email.includes("@") || busy) return;
              setBusy(true);
              const ok = await server("invite", email.trim(), role, name.trim());
              setBusy(false);
              if (!ok) return;
              act("Invited staff", inviteStaff(name.trim(), email.trim(), role), { detail: `${name.trim()} as ${ROLES.find((r) => r.v === role)?.l}`, noUndo: live });
              setName("");
              setEmail("");
            }}
          >
            <div style={{ fontWeight: 800, marginBottom: 12 }}>Invite someone</div>
            <div className="cp-field">
              <label htmlFor="inv-name">Name</label>
              <input id="inv-name" className="cp-input" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="cp-field" style={{ marginTop: 10 }}>
              <label htmlFor="inv-email">Email</label>
              <input id="inv-email" type="email" className="cp-input" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="cp-field" style={{ marginTop: 10 }}>
              <label>Role</label>
              {ROLES.filter((r) => r.v !== "owner").map((r) => (
                <label key={r.v} className="dk-check" style={{ alignItems: "flex-start", minHeight: 0, padding: "6px 0" }}>
                  <input type="radio" name="role" checked={role === r.v} onChange={() => setRole(r.v)} style={{ marginTop: 2 }} />
                  <span>
                    {r.l}
                    <span className="muted" style={{ display: "block", fontWeight: 500, fontSize: 12.5 }}>{r.can}</span>
                  </span>
                </label>
              ))}
            </div>
            <button className="btn btn-primary" type="submit" style={{ marginTop: 12, width: "100%", justifyContent: "center" }} disabled={!name.trim() || !email.includes("@") || busy}>
              {busy ? "Sending…" : "Send invite"}
            </button>
            <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>They get an email link to set a password and land in the Director Desk. Referees don&rsquo;t need an account: they use the code from the Court Board.</p>
          </form>
        </div>
      </div>
    </div>
  );
}
