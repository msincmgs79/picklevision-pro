"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PageIntro } from "../../../components/competition/ui";
import { getCourts, matchOnCourt, teamLabel } from "../../../lib/competition/data";

// Referee entry. The TD hands each referee a court code (in production a
// short-lived code tied to the match); here the code is the court number.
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
          if (code.trim()) router.push(`/score/${encodeURIComponent(code.trim())}`);
        }}
      >
        <div className="cp-field">
          <label htmlFor="court-code">Court code from the TD</label>
          <input
            id="court-code"
            className="cp-input"
            inputMode="numeric"
            autoComplete="off"
            placeholder="e.g. 1"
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
