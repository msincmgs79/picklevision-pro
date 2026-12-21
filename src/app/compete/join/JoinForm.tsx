"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import { isSupabaseConfigured } from "../../../lib/supabase/config";
import { cleanCode, showCode, uid } from "../../../lib/competition/desk/engine";
import { seedState, DESK_VERSION } from "../../../lib/competition/desk/seed";
import type { DeskState } from "../../../lib/competition/desk/types";
import { payEntry } from "../../../components/competition/PendingEntries";

type Div = { id: string; code: string; name: string; doubles: boolean; maxRating?: number; cap: number; count: number };
type Found = { eventId: string; name: string; startDate: string; endDate: string; fee?: number; payOnline?: boolean; clubName?: string; divisions: Div[] };

const DEMO_KEY = "pv-desk-v1";

// Demo mode (no live data yet): read and write the Director Desk's sample
// data in this browser, so the whole flow can be tried end to end.
function demoState(): DeskState {
  try {
    const s = JSON.parse(localStorage.getItem(DEMO_KEY) || "null") as DeskState | null;
    if (s && s.version === DESK_VERSION) return s;
  } catch {}
  return seedState();
}
function demoFind(code: string): Found | null {
  const s = demoState();
  const ev = s.events.find((e) => e.entryCodeOn && e.entryCode === code && e.status !== "finished");
  if (!ev) return null;
  return {
    eventId: ev.id,
    name: ev.name,
    startDate: ev.startDate,
    endDate: ev.endDate,
    fee: ev.fee,
    payOnline: ev.payOnline,
    clubName: s.settings.name,
    divisions: ev.divisions.map((d) => ({ ...d, count: s.entries.filter((x) => x.eventId === ev.id && x.divisionId === d.id).length })),
  };
}

const MESSAGES: Record<string, string> = {
  requested: "",
  already_requested: "You've already asked to enter this division. The director will confirm it.",
  already_entered: "You're already entered in this division.",
  full: "That division is full. Ask the club about the waiting list.",
  bad_code: "That entry code isn't open any more. Check it with the club.",
  bad_division: "Pick a division.",
  bad_input: "Check your name, partner and note.",
};

const dateRange = (a: string, b: string) => {
  const f = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  return a === b ? f(a) : `${f(a)} – ${f(b)}`;
};

export default function JoinForm({ live, signedIn, defaultName, initialCode }: { live: boolean; signedIn: boolean; defaultName: string; initialCode: string }) {
  const useLive = live && isSupabaseConfigured;
  const [code, setCode] = useState(initialCode);
  const [found, setFound] = useState<Found | null>(null);
  const [msg, setMsg] = useState<{ tone: "bad" | "good"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [doneCount, setDoneCount] = useState(1);

  const [div, setDiv] = useState("");
  const [name, setName] = useState(defaultName);
  const [dupr, setDupr] = useState("");
  const [partner, setPartner] = useState("");
  const [partnerEmail, setPartnerEmail] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (initialCode) lookup(initialCode);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const loginHref = `/login?next=${encodeURIComponent(`/compete/join?code=${cleanCode(code)}`)}`;

  async function lookup(raw: string) {
    const c = cleanCode(raw);
    setMsg(null);
    setFound(null);
    setDone("");
    if (c.length !== 6) return setMsg({ tone: "bad", text: "Codes have 6 letters and numbers, like NYL-88K." });
    setBusy(true);
    try {
      let ev: Found | null = null;
      if (useLive) {
        const { data } = await createClient().rpc("entry_event_by_code", { p_code: c });
        ev = (data as Found | null) ?? null;
      } else ev = demoFind(c);
      if (ev) {
        setFound(ev);
        setDiv(ev.divisions.find((d) => d.count < d.cap)?.id ?? "");
        return;
      }
      // Not an event code: try it as a personal claim code.
      if (useLive) {
        if (!signedIn) return setMsg({ tone: "bad", text: "That isn't an open event code. If it's your personal code, sign in first, then type it again." });
        const { data, error } = await createClient().rpc("claim_with_code", { p_code: c });
        if (!error && data) return setMsg({ tone: "good", text: `Linked. Your account is now ${data} in the club's results. Open My events to see your matches.` });
      } else {
        const s = demoState();
        const p = s.players.find((x) => x.claimCode === c && !x.pvUserId);
        if (p) {
          s.players = s.players.map((x) => (x.id === p.id ? { ...x, pvUserId: "demo-user" } : x));
          localStorage.setItem(DEMO_KEY, JSON.stringify(s));
          return setMsg({ tone: "good", text: `Linked to ${p.name} (sample data, this browser only).` });
        }
      }
      setMsg({ tone: "bad", text: "We couldn't find that code. Check it with the club, or ask them for a new one." });
    } catch {
      setMsg({ tone: "bad", text: "Couldn't check the code. Try again." });
    } finally {
      setBusy(false);
    }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!found) return;
    const d = found.divisions.find((x) => x.id === div);
    if (!d) return setMsg({ tone: "bad", text: MESSAGES.bad_division });
    if (!name.trim()) return setMsg({ tone: "bad", text: "Add your name as it should show on the draw." });
    setBusy(true);
    setMsg(null);
    try {
      let result = "requested";
      if (useLive) {
        const { data, error } = await createClient().rpc("request_entry", {
          p_code: cleanCode(code),
          p_division: d.id,
          p_name: name.trim(),
          p_dupr: parseFloat(dupr) || null,
          p_partner_name: d.doubles ? partner.trim() || null : null,
          p_partner_email: d.doubles ? partnerEmail.trim() || null : null,
          p_note: note.trim() || null,
        });
        if (error) throw error;
        result = String(data);
      } else {
        const s = demoState();
        s.requests = [
          ...(s.requests ?? []),
          {
            id: uid("rq"),
            eventId: found.eventId,
            divisionId: d.id,
            at: new Date().toISOString(),
            pvUserId: "demo-user",
            name: name.trim(),
            dupr: parseFloat(dupr) || undefined,
            partnerName: d.doubles ? partner.trim() || undefined : undefined,
            partnerEmail: d.doubles ? partnerEmail.trim() || undefined : undefined,
            note: note.trim() || undefined,
          },
        ];
        localStorage.setItem(DEMO_KEY, JSON.stringify(s));
      }
      if (result === "requested") {
        setDone(`${d.code}${d.doubles && partner.trim() ? ` with ${partner.trim()}` : ""}`);
        setDoneCount(d.doubles && partner.trim() ? 2 : 1);
      }
      else setMsg({ tone: "bad", text: MESSAGES[result] ?? "Something went wrong. Try again." });
    } catch {
      setMsg({ tone: "bad", text: "Couldn't send your entry. Try again." });
    } finally {
      setBusy(false);
    }
  }

  async function payNow() {
    if (!found) return;
    if (!useLive) return setMsg({ tone: "bad", text: "Sample data: online payment works once the event is live." });
    setBusy(true);
    setMsg(null);
    try {
      const { data } = await createClient().rpc("my_competition_entries");
      const mine = ((data as { kind: string; id: string; eventId: string; paid: boolean }[]) ?? []).find((x) => x.kind === "request" && x.eventId === found.eventId && !x.paid);
      const err = mine ? await payEntry("request", mine.id) : "Couldn't find your entry. Pay from My events.";
      if (err) setMsg({ tone: "bad", text: err });
    } finally {
      setBusy(false);
    }
  }

  const division = found?.divisions.find((d) => d.id === div);

  return (
    <>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          lookup(code);
        }}
      >
        <div className="cp-field">
          <label htmlFor="join-code">Your code</label>
          <input
            id="join-code"
            className="cp-input"
            autoComplete="off"
            autoCapitalize="characters"
            placeholder="ABC-123"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            style={{ fontSize: 22, letterSpacing: "0.18em", fontWeight: 800, textTransform: "uppercase" }}
          />
        </div>
        <button className="btn btn-primary" type="submit" disabled={busy} style={{ marginTop: 12, width: "100%", justifyContent: "center", minHeight: 48 }}>
          {busy && !found ? "Checking…" : "Continue"}
        </button>
        {msg && !found && (
          <div role="status" style={{ marginTop: 10, color: msg.tone === "bad" ? "var(--poor)" : "var(--good, #5fe08a)", fontWeight: 600, fontSize: 14 }}>
            {msg.text}
            {msg.tone === "good" && (
              <>
                {" "}
                <Link href="/compete/me" style={{ color: "var(--primary)" }}>My events →</Link>
              </>
            )}
          </div>
        )}
      </form>

      {found && (
        <div className="card" style={{ marginTop: 14 }}>
          <div className="cp-mono" style={{ color: "var(--primary)" }}>{found.clubName ?? "Entry open"} · code {showCode(cleanCode(code))}</div>
          <div className="section-title" style={{ marginTop: 4 }}>{found.name}</div>
          <p className="muted" style={{ marginTop: 2 }}>
            {dateRange(found.startDate, found.endDate)}
            {found.fee ? ` · ${found.fee.toLocaleString()} THB per player, ${found.payOnline ? "pay online or at the club" : "paid at the club"}` : ""}
          </p>

          {done ? (
            <div style={{ marginTop: 14 }}>
              <div className="cp-pill good">Sent</div>
              <p style={{ marginTop: 8 }}>
                You asked to enter <b>{done}</b>. The tournament director confirms entries, and it shows under My events once approved.
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                {found.payOnline && !!found.fee && (
                  <button type="button" className="btn btn-primary" disabled={busy} onClick={() => payNow()}>
                    {busy ? "Opening…" : `Pay ฿${(found.fee * doneCount).toLocaleString()} now`}
                  </button>
                )}
                <Link href="/compete/me" className="btn">My events</Link>
              </div>
              {msg && <div role="status" style={{ marginTop: 10, color: "var(--poor)", fontWeight: 600, fontSize: 14 }}>{msg.text}</div>}
            </div>
          ) : useLive && !signedIn ? (
            <div style={{ marginTop: 14 }}>
              <p>Sign in to PickleVision to enter. Your entry and results link to your account, next to your AI analysis.</p>
              <Link href={loginHref} className="btn btn-primary" style={{ marginTop: 8 }}>Sign in to enter</Link>
            </div>
          ) : (
            <form onSubmit={send} style={{ marginTop: 14 }}>
              <fieldset className="cp-field" style={{ border: 0, padding: 0, margin: 0 }}>
                <legend style={{ marginBottom: 6, fontWeight: 600 }}>Division</legend>
                <div style={{ display: "grid", gap: 8 }}>
                  {found.divisions.map((d) => {
                    const full = d.count >= d.cap;
                    return (
                      <label key={d.id} className={`cp-row${div === d.id ? " on" : ""}`} style={{ cursor: full ? "not-allowed" : "pointer", opacity: full ? 0.5 : 1, borderColor: div === d.id ? "var(--primary)" : undefined }}>
                        <input type="radio" name="div" value={d.id} checked={div === d.id} disabled={full} onChange={() => setDiv(d.id)} />
                        <div style={{ flex: 1 }}>
                          <b>{d.name}</b>
                          <div className="muted" style={{ fontSize: 13 }}>
                            {d.doubles ? "Doubles" : "Singles"}
                            {d.maxRating ? ` · up to ${d.maxRating.toFixed(1)}` : ""}
                          </div>
                        </div>
                        <span className="cp-mono">{full ? "Full" : `${d.cap - d.count} places left`}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              <div className="cp-field" style={{ marginTop: 12 }}>
                <label htmlFor="j-name">Your name (as on the draw)</label>
                <input id="j-name" className="cp-input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
              </div>
              <div className="cp-field" style={{ marginTop: 10 }}>
                <label htmlFor="j-dupr">Your DUPR rating (if you have one)</label>
                <input id="j-dupr" className="cp-input" inputMode="decimal" placeholder="e.g. 3.45" value={dupr} onChange={(e) => setDupr(e.target.value)} />
              </div>
              {division?.doubles && (
                <>
                  <div className="cp-field" style={{ marginTop: 10 }}>
                    <label htmlFor="j-partner">Partner&apos;s name</label>
                    <input id="j-partner" className="cp-input" placeholder="Leave empty and the club can pair you" value={partner} onChange={(e) => setPartner(e.target.value)} />
                  </div>
                  {partner.trim() && (
                    <div className="cp-field" style={{ marginTop: 10 }}>
                      <label htmlFor="j-pemail">Partner&apos;s email (optional, links their account too)</label>
                      <input id="j-pemail" type="email" className="cp-input" value={partnerEmail} onChange={(e) => setPartnerEmail(e.target.value)} />
                    </div>
                  )}
                </>
              )}
              <div className="cp-field" style={{ marginTop: 10 }}>
                <label htmlFor="j-note">Note to the director (optional)</label>
                <input id="j-note" className="cp-input" placeholder="e.g. can only play after 10am" value={note} onChange={(e) => setNote(e.target.value)} maxLength={280} />
              </div>
              {msg && <div role="status" style={{ marginTop: 10, color: "var(--poor)", fontWeight: 600, fontSize: 14 }}>{msg.text}</div>}
              <button className="btn btn-primary" type="submit" disabled={busy || !div} style={{ marginTop: 14, width: "100%", justifyContent: "center", minHeight: 48 }}>
                {busy ? "Sending…" : "Send my entry"}
              </button>
              {!useLive && <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>Sample data: your entry goes to the Director Desk in this browser.</p>}
            </form>
          )}
        </div>
      )}
    </>
  );
}
