"use client";

import { useEffect, useState } from "react";
import { createClient } from "../../lib/supabase/client";
import { isSupabaseConfigured } from "../../lib/supabase/config";
import { enablePush, isPushEnabled, pushSupported } from "../../lib/push";

type Item = {
  kind: "request" | "entry";
  id: string;
  eventName?: string;
  division?: string;
  partnerName?: string;
  startDate?: string;
  players?: number;
  fee?: number;
  payOnline?: boolean;
  paid?: boolean;
};

/** Opens Stripe Checkout for one of the player's own entries. */
export async function payEntry(kind: Item["kind"], id: string): Promise<string | null> {
  const res = await fetch("/api/compete/pay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, id }) });
  const j = await res.json().catch(() => ({}));
  if (res.ok && j.url) {
    window.location.href = j.url;
    return null;
  }
  return j.error || "Couldn't start payment.";
}

// "My entries": what the player asked to enter (waiting for the director) and
// what they're entered in, with Pay now when the event takes payment online,
// and a switch for phone alerts when they're called to court.
export default function PendingEntries({ live }: { live: boolean }) {
  const [list, setList] = useState<Item[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [alerts, setAlerts] = useState<"on" | "off" | "na">("na");

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("paid")) setMsg("Payment received. Thank you!");
    if (live && isSupabaseConfigured) {
      createClient()
        .rpc("my_competition_entries")
        .then(({ data }) => Array.isArray(data) && setList(data as Item[]));
      if (pushSupported()) isPushEnabled().then((on) => setAlerts(on ? "on" : "off"));
      return;
    }
    try {
      const s = JSON.parse(localStorage.getItem("pv-desk-v1") || "null");
      const reqs = (s?.requests ?? []).filter((r: { pvUserId: string }) => r.pvUserId === "demo-user");
      setList(
        reqs.map((r: { id: string; eventId: string; divisionId: string; partnerName?: string; paidOnline?: number }) => {
          const ev = s.events.find((e: { id: string }) => e.id === r.eventId);
          return {
            kind: "request",
            id: r.id,
            eventName: ev?.name,
            startDate: ev?.startDate,
            partnerName: r.partnerName,
            players: r.partnerName ? 2 : 1,
            fee: ev?.fee,
            payOnline: ev?.payOnline,
            paid: !!r.paidOnline,
            division: ev?.divisions.find((d: { id: string }) => d.id === r.divisionId)?.name,
          };
        })
      );
    } catch {}
  }, [live]);

  async function pay(it: Item) {
    if (!live) return setMsg("Sample data: online payment works once the event is live.");
    setBusy(it.id);
    const err = await payEntry(it.kind, it.id);
    if (err) setMsg(err);
    setBusy("");
  }

  async function turnOnAlerts() {
    const ok = await enablePush(createClient());
    setAlerts(ok ? "on" : "off");
    setMsg(ok ? "Match alerts are on for this phone." : "Alerts are blocked. Allow notifications for this site in your phone's settings.");
  }

  if (!list.length && !msg) return null;
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <div className="cp-mono" style={{ color: "var(--primary)" }}>My entries</div>
        {live && alerts === "off" && list.length > 0 && (
          <button type="button" className="btn btn-sm" onClick={turnOnAlerts}>
            🔔 Alert me when I&apos;m called to court
          </button>
        )}
        {alerts === "on" && <span className="cp-pill good">Match alerts on</span>}
      </div>
      {msg && <p role="status" style={{ marginTop: 8, fontWeight: 600 }}>{msg}</p>}
      {list.map((r) => {
        const total = (r.fee ?? 0) * (r.players ?? 1);
        return (
          <div key={r.id} style={{ marginTop: 10, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <b>{r.eventName ?? "Event"}</b> · {r.division ?? "Division"}
              {r.partnerName ? ` with ${r.partnerName}` : ""}
              {r.startDate ? <span className="muted"> · {new Date(`${r.startDate}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span> : null}
              <div style={{ marginTop: 4, display: "flex", gap: 6, flexWrap: "wrap" }}>
                {r.kind === "request" ? <span className="cp-pill">Waiting for the director</span> : <span className="cp-pill good">Entered</span>}
                {r.paid ? <span className="cp-pill good">Paid</span> : total > 0 ? <span className="cp-pill">฿{total.toLocaleString()} {r.payOnline ? "to pay" : "· pay at the club"}</span> : null}
              </div>
            </div>
            {!r.paid && r.payOnline && total > 0 && (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy === r.id} onClick={() => pay(r)}>
                {busy === r.id ? "Opening…" : `Pay ฿${total.toLocaleString()}`}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
