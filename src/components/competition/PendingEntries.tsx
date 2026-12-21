"use client";

import { useEffect, useState } from "react";
import { createClient } from "../../lib/supabase/client";
import { isSupabaseConfigured } from "../../lib/supabase/config";

type Req = { id: string; eventName?: string; division?: string; partnerName?: string; startDate?: string };

// Entries the player sent with an entry code that the director hasn't
// approved yet, so they can see their request arrived.
export default function PendingEntries({ live }: { live: boolean }) {
  const [list, setList] = useState<Req[]>([]);
  useEffect(() => {
    if (live && isSupabaseConfigured) {
      createClient()
        .rpc("my_entry_requests")
        .then(({ data }) => Array.isArray(data) && setList(data as Req[]));
      return;
    }
    try {
      const s = JSON.parse(localStorage.getItem("pv-desk-v1") || "null");
      const reqs = (s?.requests ?? []).filter((r: { pvUserId: string }) => r.pvUserId === "demo-user");
      setList(
        reqs.map((r: { id: string; eventId: string; divisionId: string; partnerName?: string }) => {
          const ev = s.events.find((e: { id: string }) => e.id === r.eventId);
          return { id: r.id, eventName: ev?.name, startDate: ev?.startDate, partnerName: r.partnerName, division: ev?.divisions.find((d: { id: string }) => d.id === r.divisionId)?.name };
        })
      );
    } catch {}
  }, [live]);
  if (!list.length) return null;
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="cp-mono" style={{ color: "var(--amber, #fbbf57)" }}>Waiting for the director</div>
      {list.map((r) => (
        <div key={r.id} style={{ marginTop: 8 }}>
          <b>{r.eventName ?? "Event"}</b> · {r.division ?? "Division"}
          {r.partnerName ? ` with ${r.partnerName}` : ""}
          {r.startDate ? <span className="muted"> · {new Date(`${r.startDate}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span> : null}
        </div>
      ))}
    </div>
  );
}
