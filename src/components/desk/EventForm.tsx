"use client";

import { useState } from "react";
import { useDesk } from "../../lib/competition/desk/store";
import { newDivision } from "../../lib/competition/desk/actions";
import type { DeskDivision, DeskEvent, DrawType } from "../../lib/competition/desk/types";
import type { ScoringFormat } from "../../lib/competition/types";

export const FORMAT_LABEL: Record<ScoringFormat, string> = {
  sideout11: "Side-out to 11",
  rally15: "Rally to 15",
  rally21: "Rally to 21",
};

export const DRAW_LABEL: Record<DrawType, string> = {
  single_elim: "Knockout",
  pools_to_bracket: "Pools then knockout",
  round_robin: "Round robin",
  double_elim: "Double elimination",
};

const PRESETS: { code: string; name: string; doubles: boolean }[] = [
  { code: "MD", name: "Men's Doubles", doubles: true },
  { code: "WD", name: "Women's Doubles", doubles: true },
  { code: "Mixed", name: "Mixed Doubles", doubles: true },
  { code: "Singles", name: "Singles", doubles: false },
];
const LEVELS = ["Open", "3.0", "3.5", "4.0", "4.5+"];

export type FormSection = "basics" | "courts" | "divisions";

function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="dk-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.v)} type="button" role="radio" aria-checked={value === o.v} className={value === o.v ? "on" : ""} onClick={() => onChange(o.v)}>
          {o.l}
        </button>
      ))}
    </div>
  );
}

/** The event settings form, shown in steps by the wizard or all at once on Setup. */
export default function EventForm({ ev, onChange, sections }: { ev: DeskEvent; onChange: (ev: DeskEvent) => void; sections: FormSection[] }) {
  const { state } = useDesk();
  const [preset, setPreset] = useState(0);
  const [level, setLevel] = useState("3.5");
  const set = (patch: Partial<DeskEvent>) => onChange({ ...ev, ...patch });
  const setDiv = (id: string, patch: Partial<DeskDivision>) => set({ divisions: ev.divisions.map((d) => (d.id === id ? { ...d, ...patch } : d)) });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {sections.includes("basics") && (
        <div className="card">
          <div className="dk-form">
            <div className="cp-field full">
              <label htmlFor="ev-name">Event name</label>
              <input id="ev-name" className="cp-input" value={ev.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. 88 Summer Open" />
            </div>
            <div className="cp-field">
              <label htmlFor="ev-start">First day</label>
              <input id="ev-start" type="date" className="cp-input" value={ev.startDate} onChange={(e) => set({ startDate: e.target.value, endDate: ev.endDate < e.target.value ? e.target.value : ev.endDate })} />
            </div>
            <div className="cp-field">
              <label htmlFor="ev-end">Last day</label>
              <input id="ev-end" type="date" className="cp-input" value={ev.endDate} min={ev.startDate} onChange={(e) => set({ endDate: e.target.value })} />
            </div>
            <div className="cp-field">
              <label htmlFor="ev-fee">Entry fee per player (THB)</label>
              <input id="ev-fee" className="cp-input" inputMode="numeric" value={ev.fee} onChange={(e) => set({ fee: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
            </div>
          </div>
        </div>
      )}

      {sections.includes("courts") && (
        <div className="card">
          <div className="cp-field">
            <label>Courts for this event</label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {state.courts.map((c) => {
                const on = ev.courtIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={on}
                    className={"btn" + (on ? " btn-primary" : "")}
                    style={{ minWidth: 96, justifyContent: "center" }}
                    onClick={() => set({ courtIds: on ? ev.courtIds.filter((x) => x !== c.id) : [...ev.courtIds, c.id] })}
                  >
                    {c.name}
                    {c.hasCamera ? " ●" : ""}
                  </button>
                );
              })}
            </div>
            <span className="muted" style={{ fontSize: 12.5 }}>● has a camera for streaming</span>
          </div>
          <div className="dk-form" style={{ marginTop: 16 }}>
            <div className="cp-field">
              <label htmlFor="ev-first">First match</label>
              <input id="ev-first" type="time" className="cp-input" value={ev.firstStart} onChange={(e) => set({ firstStart: e.target.value })} />
            </div>
            <div className="cp-field">
              <label>Time per match</label>
              <Seg label="Time per match" value={ev.slotMinutes} onChange={(v) => set({ slotMinutes: v })} options={[20, 30, 40, 50].map((v) => ({ v, l: `${v} min` }))} />
            </div>
            <div className="cp-field">
              <label>Minimum rest between a player&rsquo;s matches</label>
              <Seg label="Minimum rest" value={ev.restMinutes} onChange={(v) => set({ restMinutes: v })} options={[0, 10, 20, 30].map((v) => ({ v, l: v ? `${v} min` : "None" }))} />
            </div>
          </div>
        </div>
      )}

      {sections.includes("divisions") && (
        <div className="card">
          <div className="cp-field">
            <label>Add a division</label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <Seg label="Division type" value={preset} onChange={setPreset} options={PRESETS.map((p, i) => ({ v: i, l: p.code }))} />
              <Seg label="Level" value={level} onChange={setLevel} options={LEVELS.map((l) => ({ v: l, l }))} />
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const p = PRESETS[preset];
                  const d = newDivision(`${p.code} ${level}`, `${p.name} ${level}`, p.doubles, state.settings.defaultFormat);
                  const num = parseFloat(level);
                  set({ divisions: [...ev.divisions, { ...d, maxRating: Number.isFinite(num) ? num + 0.25 : undefined }] });
                }}
              >
                + Add
              </button>
            </div>
          </div>
          <div style={{ marginTop: 14 }}>
            {ev.divisions.length === 0 && <div className="dk-allgood">No divisions yet. Pick a type and level, then Add.</div>}
            {ev.divisions.map((d) => (
              <div key={d.id} className="dk-div-card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 }}>
                  <input className="cp-input" aria-label="Division name" value={d.name} onChange={(e) => setDiv(d.id, { name: e.target.value })} style={{ fontWeight: 700, maxWidth: 320 }} />
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => set({ divisions: ev.divisions.filter((x) => x.id !== d.id) })}>
                    Remove
                  </button>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                  <Seg label="Scoring" value={d.format} onChange={(v) => setDiv(d.id, { format: v })} options={(Object.keys(FORMAT_LABEL) as ScoringFormat[]).map((v) => ({ v, l: FORMAT_LABEL[v] }))} />
                  <Seg label="Games" value={d.bestOf} onChange={(v) => setDiv(d.id, { bestOf: v })} options={[{ v: 1 as const, l: "1 game" }, { v: 3 as const, l: "Best of 3" }]} />
                  <Seg
                    label="Draw"
                    value={d.drawType}
                    onChange={(v) => setDiv(d.id, { drawType: v })}
                    options={(["single_elim", "pools_to_bracket", "round_robin"] as DrawType[]).map((v) => ({ v, l: DRAW_LABEL[v] }))}
                  />
                  <label className="dk-check" style={{ fontWeight: 600 }}>
                    Max teams
                    <input className="cp-input" inputMode="numeric" value={d.cap} onChange={(e) => setDiv(d.id, { cap: Number(e.target.value.replace(/\D/g, "")) || 0 })} style={{ width: 70, height: 38 }} />
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function blankEvent(id: string, courts: string[]): DeskEvent {
  const d = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10);
  return {
    id,
    name: "",
    startDate: d,
    endDate: d,
    status: "draft",
    courtIds: courts,
    fee: 800,
    divisions: [],
    drawsPublished: [],
    schedulePublished: false,
    firstStart: "08:30",
    slotMinutes: 40,
    restMinutes: 20,
  };
}
