"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { useDesk } from "../../../../../lib/competition/desk/store";
import { uid } from "../../../../../lib/competition/desk/engine";
import { addPlayers } from "../../../../../lib/competition/desk/actions";
import { DeskHead } from "../../../../../components/desk/ui";
import type { DeskPlayer, Entry } from "../../../../../lib/competition/desk/types";

type Field = "name" | "partner" | "email" | "phone" | "gender" | "dupr" | "duprId" | "division" | "paid" | "skip";

const FIELDS: { key: Field; label: string; guess: RegExp }[] = [
  { key: "name", label: "Player name", guess: /^(player|name|full ?name|player ?1)/i },
  { key: "partner", label: "Partner name", guess: /partner|player ?2/i },
  { key: "email", label: "Email", guess: /mail/i },
  { key: "phone", label: "Phone / LINE", guess: /phone|mobile|line|tel/i },
  { key: "gender", label: "Gender", guess: /gender|sex/i },
  { key: "dupr", label: "DUPR rating", guess: /^(dupr|rating|level)$|dupr ?rating/i },
  { key: "duprId", label: "DUPR ID", guess: /dupr ?id/i },
  { key: "division", label: "Division", guess: /division|event|category|bracket/i },
  { key: "paid", label: "Paid", guess: /paid|payment/i },
  { key: "skip", label: "Don't import", guess: /^$/ },
];

const TEMPLATE = "Player name,Partner name,Email,Phone,Gender,DUPR rating,DUPR ID,Division,Paid\nSomchai Rattana,Daniel Lee,somchai@example.com,0812345678,M,3.58,,MD 3.5,yes\nMai Nakamura,,mai@example.com,,F,3.55,,WD 3.0,no\n";

/** Parses CSV, or tab-separated text pasted from Excel / Google Sheets. */
function parse(text: string): string[][] {
  const sep = text.split("\n")[0].includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some((c) => c)) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c)) rows.push(row);
  return rows;
}

function guess(header: string, used: Set<Field>): Field {
  const f = FIELDS.find((x) => x.key !== "skip" && !used.has(x.key) && x.guess.test(header.trim()));
  return f?.key ?? "skip";
}

function Importer() {
  const { state, act } = useDesk();
  const router = useRouter();
  const params = useSearchParams();
  const events = state.events.filter((e) => e.status !== "finished");
  const [eventId, setEventId] = useState(params?.get("event") ?? events[0]?.id ?? "");
  const ev = state.events.find((e) => e.id === eventId);
  const [step, setStep] = useState(1);
  const [rows, setRows] = useState<string[][]>([]);
  const [map, setMap] = useState<Field[]>([]);
  const [paste, setPaste] = useState("");
  const [over, setOver] = useState(false);
  const [pickedDiv, setFallbackDiv] = useState("");
  // Desk data loads from the browser after first render, so fall back to the event's first division.
  const fallbackDiv = ev?.divisions.some((d) => d.id === pickedDiv) ? pickedDiv : ev?.divisions[0]?.id ?? "";
  const [skip, setSkip] = useState<Set<number>>(new Set());

  function load(text: string) {
    const r = parse(text);
    if (r.length < 2) return;
    const used = new Set<Field>();
    const m = r[0].map((h) => {
      const g = guess(h, used);
      if (g !== "skip") used.add(g);
      return g;
    });
    setRows(r);
    setMap(m);
    setStep(2);
  }

  const col = (f: Field) => map.indexOf(f);
  const val = (r: string[], f: Field) => (col(f) >= 0 ? r[col(f)] ?? "" : "");

  const checked = useMemo(() => {
    if (!ev) return [];
    const seen = new Map<string, number>();
    return rows.slice(1).map((r, i) => {
      const name = val(r, "name");
      const partner = val(r, "partner");
      const divText = val(r, "division").toLowerCase();
      const div = ev.divisions.find((d) => divText && (d.code.toLowerCase() === divText || d.name.toLowerCase() === divText || d.code.toLowerCase().includes(divText))) ?? ev.divisions.find((d) => d.id === fallbackDiv);
      const dupr = parseFloat(val(r, "dupr"));
      const issues: { text: string; bad?: boolean }[] = [];
      if (!name) issues.push({ text: "No name", bad: true });
      if (!div) issues.push({ text: "Unknown division", bad: true });
      if (div?.doubles && !partner) issues.push({ text: "Needs a partner" });
      if (div?.maxRating && dupr > div.maxRating) issues.push({ text: `Rating ${dupr} above ${div.maxRating}` });
      const key = (val(r, "duprId") || `${name}|${val(r, "phone")}`).toLowerCase();
      if (name && seen.has(key)) issues.push({ text: `Duplicate of row ${seen.get(key)! + 2}` });
      else seen.set(key, i);
      const existing = state.players.find((p) => p.name.toLowerCase() === name.toLowerCase() || (p.duprId && p.duprId === val(r, "duprId")));
      if (existing) issues.push({ text: "Already in your player list (will be reused)" });
      if (!/^(y|yes|paid|true|1)$/i.test(val(r, "paid"))) issues.push({ text: "Unpaid" });
      return { i, r, name, partner, div, dupr, issues, existing };
    });
  }, [rows, map, ev, fallbackDiv, state.players]); // eslint-disable-line react-hooks/exhaustive-deps

  const blocking = checked.filter((c) => c.issues.some((x) => x.bad) && !skip.has(c.i));
  const toImport = checked.filter((c) => !skip.has(c.i) && !c.issues.some((x) => x.bad) && !c.issues.some((x) => x.text.startsWith("Duplicate")));

  function doImport() {
    if (!ev) return;
    const players: DeskPlayer[] = [];
    const entries: Entry[] = [];
    const byName = new Map(state.players.map((p) => [p.name.toLowerCase(), p.id]));
    const getId = (name: string, extra: Partial<DeskPlayer>) => {
      const k = name.toLowerCase();
      if (byName.has(k)) return byName.get(k)!;
      const p: DeskPlayer = { id: uid("pl"), name, ...extra };
      players.push(p);
      byName.set(k, p.id);
      return p.id;
    };
    toImport.forEach((c) => {
      const g = val(c.r, "gender").toUpperCase()[0];
      const a = getId(c.name, {
        email: val(c.r, "email") || undefined,
        phone: val(c.r, "phone") || undefined,
        gender: g === "M" || g === "F" ? g : undefined,
        dupr: Number.isFinite(c.dupr) ? c.dupr : undefined,
        duprId: val(c.r, "duprId") || undefined,
      });
      const b = c.partner ? getId(c.partner, {}) : null;
      entries.push({ id: uid("en"), eventId: ev.id, divisionId: c.div!.id, playerIds: b ? [a, b] : [a], paid: /^(y|yes|paid|true|1)$/i.test(val(c.r, "paid")), checkedIn: false });
    });
    act("Imported players", addPlayers(players, entries), { detail: `${entries.length} entries into ${ev.name}` });
    router.push(`/admin/events/${ev.id}/players`);
  }

  return (
    <div style={{ maxWidth: 980 }}>
      <DeskHead eyebrow="Players" title="Import players" sub="Nothing is saved until you press Import." right={<Link href="/admin/players" className="btn btn-sm">Cancel</Link>} />
      <div className="dk-wiz-steps">
        {["1 · Add the file", "2 · Match columns", "3 · Check and import"].map((s, i) => (
          <span key={s} className={step === i + 1 ? "on" : ""}>{s}</span>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 14, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <label className="cp-field" style={{ minWidth: 240 }}>
          <span className="cp-mono">Import into event</span>
          <select className="cp-input dk-select" value={eventId} onChange={(e) => { setEventId(e.target.value); setFallbackDiv(""); }}>
            {events.map((e) => (
              <option key={e.id} value={e.id}>{e.name}</option>
            ))}
          </select>
        </label>
        {ev && (
          <label className="cp-field" style={{ minWidth: 220 }}>
            <span className="cp-mono">Division when the file has none</span>
            <select className="cp-input dk-select" value={fallbackDiv} onChange={(e) => setFallbackDiv(e.target.value)}>
              {ev.divisions.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {step === 1 && (
        <>
          <div
            className={"dk-drop" + (over ? " over" : "")}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              const f = e.dataTransfer.files[0];
              if (f) f.text().then(load);
            }}
          >
            <div style={{ fontSize: 28 }}>⇪</div>
            <div style={{ fontWeight: 800, fontSize: 16, marginTop: 6 }}>Drop a CSV file here</div>
            <p className="muted" style={{ fontSize: 13.5, margin: "6px 0 12px" }}>From your sign-up form, Google Sheets (File → Download → CSV) or Excel (Save as CSV).</p>
            <label className="btn btn-primary">
              Choose file
              <input type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" onChange={(e) => e.target.files?.[0]?.text().then(load)} />
            </label>
            <div style={{ marginTop: 12 }}>
              <a className="dk-link" href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`} download="picklevision-players-template.csv">
                Download the template
              </a>
            </div>
          </div>
          <div className="card" style={{ marginTop: 14 }}>
            <div className="cp-field">
              <label htmlFor="paste">Or paste rows copied from Excel or Google Sheets (include the header row)</label>
              <textarea id="paste" className="cp-input" rows={5} value={paste} onChange={(e) => setPaste(e.target.value)} style={{ fontFamily: "ui-monospace, monospace", fontSize: 12.5 }} />
            </div>
            <button type="button" className="btn" style={{ marginTop: 10 }} disabled={!paste.trim()} onClick={() => load(paste)}>
              Use pasted rows
            </button>
          </div>
        </>
      )}

      {step === 2 && (
        <div className="card">
          <p className="muted" style={{ fontSize: 13.5, marginBottom: 12 }}>We guessed which column is which. Fix any that are wrong.</p>
          <div className="dk-table-wrap">
            <table className="dk-table">
              <thead>
                <tr>
                  <th>Column in your file</th>
                  <th>Example</th>
                  <th>Import as</th>
                </tr>
              </thead>
              <tbody>
                {rows[0].map((h, i) => (
                  <tr key={i}>
                    <td style={{ fontWeight: 700 }}>{h || `Column ${i + 1}`}</td>
                    <td className="muted">{rows[1]?.[i]}</td>
                    <td>
                      <select className="cp-input dk-select" aria-label={`Import ${h} as`} value={map[i]} onChange={(e) => setMap((m) => m.map((x, j) => (j === i ? (e.target.value as Field) : x)))}>
                        {FIELDS.map((f) => (
                          <option key={f.key} value={f.key}>{f.label}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="dk-wiz-foot">
            <button type="button" className="btn" onClick={() => setStep(1)}>Back</button>
            <button type="button" className="btn btn-primary" disabled={!map.includes("name")} onClick={() => setStep(3)}>
              {map.includes("name") ? "Next: check rows" : "Pick the player name column"}
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div>
          <div className="dk-stats" style={{ marginBottom: 14 }}>
            <div className="dk-stat"><div className="cp-mono">Rows</div><div className="dk-stat-v">{checked.length}</div></div>
            <div className="dk-stat"><div className="cp-mono">Ready</div><div className="dk-stat-v" style={{ color: "var(--primary)" }}>{toImport.length}</div></div>
            <div className="dk-stat"><div className="cp-mono">Must fix</div><div className="dk-stat-v" style={{ color: blocking.length ? "var(--poor)" : undefined }}>{blocking.length}</div><div className="dk-stat-s">or skip them</div></div>
            <div className="dk-stat"><div className="cp-mono">Need partner</div><div className="dk-stat-v">{checked.filter((c) => c.issues.some((x) => x.text === "Needs a partner")).length}</div><div className="dk-stat-s">pair them later</div></div>
          </div>
          <div className="dk-table-wrap">
            <table className="dk-table">
              <thead>
                <tr>
                  <th>Import</th>
                  <th>Player</th>
                  <th>Partner</th>
                  <th>Division</th>
                  <th>DUPR</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {checked.map((c) => (
                  <tr key={c.i} className={c.issues.some((x) => x.bad) ? "flag" : ""}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Import row ${c.i + 2}`}
                        checked={!skip.has(c.i)}
                        onChange={() => setSkip((s) => { const n = new Set(s); n.has(c.i) ? n.delete(c.i) : n.add(c.i); return n; })}
                        style={{ width: 18, height: 18, accentColor: "var(--primary)" }}
                      />
                    </td>
                    <td style={{ fontWeight: 600 }}>{c.name || "—"}</td>
                    <td>{c.partner || <span className="muted">—</span>}</td>
                    <td>{c.div?.code ?? "—"}</td>
                    <td>{Number.isFinite(c.dupr) ? c.dupr.toFixed(2) : "—"}</td>
                    <td>
                      {c.issues.length === 0 ? <span className="cp-pill good">Ready</span> : c.issues.map((x) => <div key={x.text} className={"dk-issue" + (x.bad ? " bad" : "")}>{x.text}</div>)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="dk-wiz-foot">
            <button type="button" className="btn" onClick={() => setStep(2)}>Back</button>
            <button type="button" className="btn btn-primary" disabled={!toImport.length || !ev} onClick={doImport}>
              Import {toImport.length} {toImport.length === 1 ? "entry" : "entries"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Importer />
    </Suspense>
  );
}
