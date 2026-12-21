"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { useDesk } from "../../lib/competition/desk/store";
import { entryLabel, STEPS, stepStatus } from "../../lib/competition/desk/engine";
import { callToCourt, correctScore, invitePlayers, newRefCode, recordForfeit, setScorer } from "../../lib/competition/desk/actions";
import type { DeskEvent, DeskMatch } from "../../lib/competition/desk/types";

export const timeOf = (iso: string) => (iso ? iso.slice(11, 16) : "—");

export function DeskHead({ eyebrow, title, sub, right }: { eyebrow?: string; title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div className="dk-head">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1 className="page-title" style={{ marginTop: 4 }}>{title}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {right && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{right}</div>}
    </div>
  );
}

export function Section({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <div className="dk-section">
      <h2>{title}</h2>
      {right}
    </div>
  );
}

export function EventStatusPill({ ev }: { ev: DeskEvent }) {
  if (ev.status === "live")
    return (
      <span className="cp-pill live">
        <span className="cp-live-dot" /> Live
      </span>
    );
  if (ev.status === "published") return <span className="cp-pill good">Published</span>;
  if (ev.status === "draft") return <span className="cp-pill warn">Draft</span>;
  return <span className="cp-pill">Finished</span>;
}

export function MatchStatusPill({ m }: { m: DeskMatch }) {
  if (m.disputed) return <span className="cp-pill bad">Disputed</span>;
  if (m.forfeit) return <span className="cp-pill">Forfeit</span>;
  switch (m.status) {
    case "live":
      return (
        <span className="cp-pill live">
          <span className="cp-live-dot" /> Live
        </span>
      );
    case "warmup":
      return <span className="cp-pill warn">Warm-up</span>;
    case "called":
      return <span className="cp-pill warn">Called</span>;
    case "final":
      return <span className="cp-pill">Final</span>;
    default:
      return <span className="cp-pill">{m.startsAt ? timeOf(m.startsAt) : "Not scheduled"}</span>;
  }
}

/** The event step bar: Setup · Players · Draws · Schedule · Run · Results. */
export function StepBar({ ev }: { ev: DeskEvent }) {
  const { state } = useDesk();
  const pathname = usePathname() ?? "";
  const status = stepStatus(state, ev);
  const base = `/admin/events/${ev.id}`;
  return (
    <nav className="dk-steps" aria-label="Event steps">
      {STEPS.map((st, i) => {
        const href = base + st.path;
        const active = st.path ? pathname.startsWith(href) : pathname === base;
        const s = status[st.key];
        return (
          <Link key={st.key} href={href} className={"dk-step" + (active ? " active" : "") + (s.done ? " done" : "")} aria-current={active ? "step" : undefined}>
            <span className="dk-step-top">
              <span className="dk-step-num">{s.done ? "✓" : i + 1}</span>
              {st.label}
            </span>
            {s.warn ? <span className="dk-step-warn">{s.warn}</span> : <span className="dk-step-ok">{s.done ? "Done" : "To do"}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

export function Modal({ title, sub, onClose, children, foot }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode; foot?: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="dk-modal-back" onClick={onClose}>
      <div className="dk-modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        {sub && <p className="muted" style={{ fontSize: 13.5, marginBottom: 12 }}>{sub}</p>}
        {children}
        <div className="dk-modal-foot">
          {foot}
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export function QR({ text }: { text: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    QRCode.toDataURL(text, { margin: 1, width: 300 }).then(setSrc).catch(() => setSrc(""));
  }, [text]);
  return src ? <img className="dk-qr" src={src} alt={`QR code for ${text}`} /> : <div className="dk-qr" />;
}

export function useMatchLabel() {
  const { state } = useDesk();
  return (m: DeskMatch) => `${entryLabel(state, m.teamA)} v ${entryLabel(state, m.teamB)}`;
}

/** Match control sheet: referee code + QR, scorer, score correction, forfeit. */
export function MatchSheet({ match, onClose }: { match: DeskMatch; onClose: () => void }) {
  const { state, act } = useDesk();
  const m = state.matches.find((x) => x.id === match.id) ?? match;
  const court = state.courts.find((c) => c.id === m.courtId);
  const label = `${entryLabel(state, m.teamA)} v ${entryLabel(state, m.teamB)}`;
  const [games, setGames] = useState<[number, number][]>(m.games.length ? m.games.map((g) => [...g] as [number, number]) : [[0, 0]]);
  const [scorer, setScorerName] = useState(court?.scorer ?? "");
  const referees = state.staff.filter((s) => s.role === "referee").map((s) => s.name);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const scoreUrl = court ? `${origin}/score/${court.number}?code=${m.refCode ?? ""}` : "";
  const where = court ? court.name : "No court";

  const setGame = (i: number, side: 0 | 1, v: string) =>
    setGames((g) => g.map((x, j) => (j === i ? ((side === 0 ? [Number(v) || 0, x[1]] : [x[0], Number(v) || 0]) as [number, number]) : x)));

  return (
    <Modal title={label} sub={`${where} · ${m.roundLabel}`} onClose={onClose}>
      {m.refCode && court && (
        <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
          <QR text={scoreUrl} />
          <div>
            <div className="cp-mono">Referee code</div>
            <div className="dk-code">{m.refCode}</div>
            <p className="muted" style={{ fontSize: 13, maxWidth: 220 }}>Scan the QR or type the code at Compete → Referee. It stops working at full time.</p>
            <button type="button" className="btn btn-sm" onClick={() => act("New referee code", newRefCode(m.id), { detail: where })}>
              New code
            </button>
          </div>
        </div>
      )}

      {court && (
        <div className="cp-field" style={{ marginBottom: 16 }}>
          <label htmlFor="sheet-scorer">Scorer on {court.name}</label>
          <div style={{ display: "flex", gap: 8 }}>
            <select id="sheet-scorer" className="cp-input dk-select" value={scorer} onChange={(e) => setScorerName(e.target.value)} style={{ flex: 1 }}>
              <option value="">No scorer (desk scores it)</option>
              {referees.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              onClick={() => act("Changed scorer", setScorer(court.id, scorer || undefined), { detail: `${court.name} → ${scorer || "desk"}` })}
            >
              Save
            </button>
          </div>
        </div>
      )}

      <div className="cp-field">
        <label>Score {m.status === "final" ? "(final)" : ""}</label>
        <div className="dk-games">
          {games.map((g, i) => (
            <div className="dk-game" key={i}>
              <span className="cp-mono">G{i + 1}</span>
              <input className="cp-input" inputMode="numeric" aria-label={`Game ${i + 1} ${entryLabel(state, m.teamA)}`} value={g[0]} onChange={(e) => setGame(i, 0, e.target.value)} />
              <span>–</span>
              <input className="cp-input" inputMode="numeric" aria-label={`Game ${i + 1} ${entryLabel(state, m.teamB)}`} value={g[1]} onChange={(e) => setGame(i, 1, e.target.value)} />
            </div>
          ))}
          {games.length < 3 && (
            <button type="button" className="btn btn-sm" onClick={() => setGames((g) => [...g, [0, 0]])}>
              + Game
            </button>
          )}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
          <button
            type="button"
            className="btn"
            onClick={() => {
              act("Corrected score", correctScore(m.id, games, false), { detail: `${label} · ${games.map((g) => g.join("–")).join(", ")}` });
              onClose();
            }}
          >
            Save score
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              act("Final score entered", correctScore(m.id, games, true), { detail: `${label} · ${games.map((g) => g.join("–")).join(", ")}` });
              onClose();
            }}
          >
            Save as final
          </button>
        </div>
      </div>

      {m.status !== "final" && (
        <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--border)" }}>
          <div className="cp-mono" style={{ marginBottom: 8 }}>Forfeit or retirement</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {(["A", "B"] as const).map((side) => (
              <button
                key={side}
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  act("Recorded forfeit", recordForfeit(m.id, side), { detail: `${entryLabel(state, side === "A" ? m.teamA : m.teamB)} withdrew` });
                  onClose();
                }}
              >
                {entryLabel(state, side === "A" ? m.teamA : m.teamB)} withdrew
              </button>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}

/** One court tile, used on Today and the Court Board. */
export function CourtTile({ courtId, onOpen }: { courtId: string; onOpen: (m: DeskMatch) => void }) {
  const { state } = useDesk();
  const court = state.courts.find((c) => c.id === courtId)!;
  const onCourt = state.matches
    .filter((m) => m.courtId === courtId && m.status !== "final")
    .sort((a, b) => (a.startsAt || "").localeCompare(b.startsAt || ""));
  const now = onCourt.find((m) => m.status === "live" || m.status === "warmup" || m.status === "called");
  const next = onCourt.find((m) => m !== now);
  const [a, b] = now?.games[now.games.length - 1] ?? [0, 0];
  const offline = court.scorer && court.scorerOnline === false;
  const alert = offline || now?.disputed || (now && !court.scorer && now.status !== "called");
  const cls = "dk-court" + (now?.status === "live" ? " live" : "") + (alert ? " alert" : "");
  const body = (
    <>
      <div className="dk-court-top">
        <b>{court.name}</b>
        {now ? <MatchStatusPill m={now} /> : <span className="cp-pill">Free</span>}
      </div>
      {now ? (
        <>
          <div className={"dk-court-team" + (a > b ? " lead" : "")}>
            <span>{entryLabel(state, now.teamA)}</span>
            {now.status === "live" && <b>{a}</b>}
          </div>
          <div className={"dk-court-team" + (b > a ? " lead" : "")}>
            <span>{entryLabel(state, now.teamB)}</span>
            {now.status === "live" && <b>{b}</b>}
          </div>
          {now.status === "live" && now.games.length > 1 && (
            <div className="cp-mono">Game {now.games.length} · {now.games.slice(0, -1).map((g) => g.join("–")).join(", ")}</div>
          )}
        </>
      ) : (
        <div className="muted" style={{ fontSize: 13.5 }}>{next ? `Next ${timeOf(next.startsAt)}: ${entryLabel(state, next.teamA)} v ${entryLabel(state, next.teamB)}` : court.nextLabel ?? "Nothing booked"}</div>
      )}
      <div className="dk-court-meta cp-mono">
        <span style={{ color: offline ? "var(--poor)" : undefined }}>{court.scorer ? (offline ? `${court.scorer} offline` : `Scorer ${court.scorer}`) : "No scorer"}</span>
        <span>{now?.streaming ? "● Stream" : court.hasCamera ? "Camera" : ""}</span>
      </div>
    </>
  );
  return now ? (
    <button type="button" className={cls} onClick={() => onOpen(now)} aria-label={`${court.name}: open match controls`}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Call-to-court picker for a ready match. */
/** Sends a phone alert to the players concerned (live mode only). */
export function usePlayerAlert() {
  const { live, clubId } = useDesk();
  return (payload: { kind: "called"; matchId: string; courtId: string } | { kind: "approved"; eventId: string; userIds: string[] }) => {
    if (!live || !clubId) return;
    fetch("/api/compete/notify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clubId, ...payload }) }).catch(() => {});
  };
}

export function CallButton({ match, small }: { match: DeskMatch; small?: boolean }) {
  const { state, act } = useDesk();
  const alertPlayers = usePlayerAlert();
  const ev = state.events.find((e) => e.id === match.eventId);
  const [open, setOpen] = useState(false);
  const busy = new Set(state.matches.filter((m) => m.courtId && ["live", "warmup", "called"].includes(m.status)).map((m) => m.courtId!));
  const courts = state.courts.filter((c) => ev?.courtIds.includes(c.id));
  const free = courts.filter((c) => !busy.has(c.id));
  const suggested = match.courtId && !busy.has(match.courtId) ? match.courtId : free[0]?.id;
  const label = `${entryLabel(state, match.teamA)} v ${entryLabel(state, match.teamB)}`;
  const call = (courtId: string) => {
    const c = state.courts.find((x) => x.id === courtId);
    act("Called to court", callToCourt(match.id, courtId), { detail: `${label} → ${c?.name}. Players notified, TVs updated.` });
    alertPlayers({ kind: "called", matchId: match.id, courtId });
    setOpen(false);
  };
  return (
    <>
      <button
        type="button"
        className={"btn btn-primary" + (small ? " btn-sm" : "")}
        disabled={!suggested}
        onClick={() => (suggested ? (free.length > 1 ? setOpen(true) : call(suggested)) : undefined)}
        title={suggested ? undefined : "No free court"}
      >
        {suggested ? "Call to court" : "No free court"}
      </button>
      {open && (
        <Modal title="Call to court" sub={label} onClose={() => setOpen(false)}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {free.map((c) => (
              <button key={c.id} type="button" className={"btn" + (c.id === suggested ? " btn-primary" : "")} onClick={() => call(c.id)} style={{ minWidth: 110, justifyContent: "center", minHeight: 48 }}>
                {c.name}
              </button>
            ))}
          </div>
          <p className="muted" style={{ fontSize: 13, marginTop: 12 }}>
            Calling assigns the court, makes a referee code, sends players a &ldquo;you&rsquo;re up&rdquo; message and shows the call on the venue TVs.
          </p>
        </Modal>
      )}
    </>
  );
}

/**
 * Invites players to PickleVision so their results link to their account.
 * Live mode sends real invite emails; players are linked automatically when
 * they sign in with the email the club has for them.
 */
export function useInvitePlayers() {
  const { state, act, live, clubId, notify } = useDesk();
  return async (ids: string[]) => {
    const players = state.players.filter((p) => ids.includes(p.id) && p.email);
    const noEmail = ids.length - players.length;
    if (!players.length) return notify("Add an email for these players first. The email is how their account gets linked.");
    if (live) {
      const res = await fetch("/api/admin/players", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clubId, emails: players.map((p) => p.email) }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return notify(j.error || "Could not send invites.");
    }
    act("Sent invites", invitePlayers(players.map((p) => p.id)), {
      detail: `${players.length} players${noEmail ? ` · ${noEmail} skipped (no email)` : ""}. They link automatically when they sign in.`,
      noUndo: live,
    });
  };
}
