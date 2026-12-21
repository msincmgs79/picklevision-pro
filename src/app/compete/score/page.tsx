"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PageIntro } from "../../../components/competition/ui";
import { getCourts, matchOnCourt, teamLabel } from "../../../lib/competition/data";

// Referee entry. The Director Desk gives each called match a 6-digit code
// (also as a QR). The court number still works for the sample data.
export default function RefereeEntry() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const courts = getCourts().map((c) => ({ c, m: matchOnCourt(c.id).now })).filter((x) => x.m);

  return (
    <div style={{ maxWidth: 560 }}>
      <PageIntro eyebrow="Referee" title="Score a match" sub="Big buttons, works offline, every tap updates TVs, the stream and fans' phones." />
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          const c = code.trim();
          if (!c) return;
          // A 6-digit referee code from the Director Desk maps to its court.
          // (Demo: looked up in this browser; with the database it is a server check.)
          if (/^\d{6}$/.test(c)) {
            try {
              const desk = JSON.parse(localStorage.getItem("pv-desk-v1") || "null");
              const m = desk?.matches?.find((x: { refCode?: string }) => x.refCode === c);
              const court = desk?.courts?.find((x: { id: string }) => x.id === m?.courtId);
              if (court) return router.push(`/score/${court.number}?code=${c}`);
            } catch {
              /* fall through */
            }
          }
          router.push(`/score/${encodeURIComponent(c)}`);
        }}
      >
        <div className="cp-field">
          <label htmlFor="court-code">Referee code or court number</label>
          <input
            id="court-code"
            className="cp-input"
            inputMode="numeric"
            autoComplete="off"
            placeholder="e.g. 404444 or 1"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </div>
        <button className="btn btn-primary" type="submit" style={{ marginTop: 12, width: "100%", justifyContent: "center", minHeight: 48 }}>
          Start scoring
        </button>
      </form>

      <div className="cp-section-head">
        <h2 className="section-title">Matches needing a scorer</h2>
      </div>
      <div className="cp-list">
        {courts.map(({ c, m }) => (
          <Link key={c.id} href={`/score/${c.number}`} className="cp-row">
            <div className="cp-ct">CT {c.number}</div>
            <div style={{ flex: 1, fontWeight: 600 }}>
              {teamLabel(m!.teamA)} <span className="muted">v</span> {teamLabel(m!.teamB)}
            </div>
            <span className="cp-mono">{c.scorer ? `Scorer: ${c.scorer}` : "Open"}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
