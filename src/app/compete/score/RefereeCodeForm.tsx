"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import { isSupabaseConfigured } from "../../../lib/supabase/config";

// The referee types the 6-digit code from the Director Desk (or scans the QR,
// which skips this screen). The code is checked on the server and opens the
// scorer for that court. A court number still works for staff and the sample data.
export default function RefereeCodeForm({ live }: { live: boolean }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const c = code.trim();
    if (!c) return;
    setMsg("");
    if (/^\d{6}$/.test(c)) {
      setBusy(true);
      try {
        if (live && isSupabaseConfigured) {
          const { data, error } = await createClient().rpc("match_by_code", { p_code: c });
          const row = Array.isArray(data) ? data[0] : null;
          if (!error && row) return router.push(`/score/${row.court_number}?code=${c}`);
          setMsg("That code isn't active. Check it with the desk.");
          return;
        }
        const desk = JSON.parse(localStorage.getItem("pv-desk-v1") || "null");
        const m = desk?.matches?.find((x: { refCode?: string }) => x.refCode === c);
        const court = desk?.courts?.find((x: { id: string }) => x.id === m?.courtId);
        if (court) return router.push(`/score/${court.number}?code=${c}`);
        setMsg("That code isn't active. Check it with the desk.");
        return;
      } catch {
        setMsg("Couldn't check the code. Try again.");
        return;
      } finally {
        setBusy(false);
      }
    }
    router.push(`/score/${encodeURIComponent(c)}`);
  }

  return (
    <form className="card" onSubmit={submit}>
      <div className="cp-field">
        <label htmlFor="court-code">Referee code from the desk</label>
        <input
          id="court-code"
          className="cp-input"
          inputMode="numeric"
          autoComplete="off"
          placeholder="6 digits"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          style={{ fontSize: 22, letterSpacing: "0.2em", fontWeight: 800 }}
        />
      </div>
      {msg && <div role="status" style={{ marginTop: 10, color: "var(--poor)", fontWeight: 600, fontSize: 14 }}>{msg}</div>}
      <button className="btn btn-primary" type="submit" disabled={busy} style={{ marginTop: 12, width: "100%", justifyContent: "center", minHeight: 48 }}>
        {busy ? "Checking…" : "Start scoring"}
      </button>
    </form>
  );
}
