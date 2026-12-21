"use client";

import { useState } from "react";
import { useDesk } from "../../../../lib/competition/desk/store";
import { addCourt, updateCourt, updateSettings } from "../../../../lib/competition/desk/actions";
import { FORMAT_LABEL } from "../../../../components/desk/EventForm";
import { DeskHead, Section } from "../../../../components/desk/ui";
import type { ScoringFormat } from "../../../../lib/competition/types";

export default function Settings() {
  const { state, act, reset, demo } = useDesk();
  const s = state.settings;
  const [key, setKey] = useState("");
  const set = (patch: Partial<typeof s>, what = "Updated club settings") => act(what, updateSettings(patch), { quiet: true });

  return (
    <div style={{ maxWidth: 860 }}>
      <DeskHead eyebrow="Club settings" title={s.name} sub="Changes save automatically." />

      <Section title="Club and branding" />
      <div className="card">
        <div className="dk-form">
          <div className="cp-field">
            <label htmlFor="s-name">Club name</label>
            <input id="s-name" className="cp-input" value={s.name} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div className="cp-field">
            <label htmlFor="s-short">Short name (TVs)</label>
            <input id="s-short" className="cp-input" value={s.shortName} onChange={(e) => set({ shortName: e.target.value })} />
          </div>
          <div className="cp-field">
            <label htmlFor="s-city">City</label>
            <input id="s-city" className="cp-input" value={s.city} onChange={(e) => set({ city: e.target.value })} />
          </div>
          <div className="cp-field">
            <label htmlFor="s-color">Brand colour</label>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input id="s-color" type="color" value={s.brandColor} onChange={(e) => set({ brandColor: e.target.value })} style={{ width: 48, height: 40, border: "none", background: "none" }} />
              <code className="muted">{s.brandColor}</code>
            </div>
          </div>
          <label className="dk-check full">
            <input type="checkbox" checked={s.poweredBy} onChange={() => set({ poweredBy: !s.poweredBy })} />
            Show &ldquo;powered by PickleVision&rdquo; on public pages and TVs
          </label>
        </div>
      </div>

      <Section title="Defaults" />
      <div className="card">
        <div className="dk-form">
          <div className="cp-field">
            <label htmlFor="s-format">Default scoring for new divisions</label>
            <select id="s-format" className="cp-input dk-select" value={s.defaultFormat} onChange={(e) => set({ defaultFormat: e.target.value as ScoringFormat })}>
              {(Object.keys(FORMAT_LABEL) as ScoringFormat[]).map((f) => (
                <option key={f} value={f}>{FORMAT_LABEL[f]}</option>
              ))}
            </select>
          </div>
          <div className="cp-field">
            <label htmlFor="s-lang">Language on TVs and referee screen</label>
            <select id="s-lang" className="cp-input dk-select" value={s.language} onChange={(e) => set({ language: e.target.value as typeof s.language })}>
              <option value="en">English</option>
              <option value="th">ไทย (Thai)</option>
              <option value="both">English + ไทย</option>
            </select>
          </div>
        </div>
      </div>

      <Section title="Courts and cameras" right={<button type="button" className="btn btn-sm" onClick={() => act("Added court", addCourt())}>+ Add court</button>} />
      <div className="dk-table-wrap">
        <table className="dk-table">
          <thead>
            <tr><th>Court</th><th>Name</th><th>Camera</th></tr>
          </thead>
          <tbody>
            {state.courts.map((c) => (
              <tr key={c.id}>
                <td className="cp-mono" style={{ color: "var(--text)" }}>{c.number}</td>
                <td><input className="cp-input" aria-label={`Name of court ${c.number}`} value={c.name} onChange={(e) => act("Renamed court", updateCourt(c.id, { name: e.target.value }), { quiet: true })} style={{ minHeight: 36 }} /></td>
                <td>
                  <label className="dk-check">
                    <input type="checkbox" checked={c.hasCamera} onChange={() => act(c.hasCamera ? "Camera removed" : "Camera added", updateCourt(c.id, { hasCamera: !c.hasCamera }), { detail: c.name })} />
                    {c.hasCamera ? "Streams" : "None"}
                  </label>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Section title="YouTube" />
      <div className="card">
        <div className="dk-form">
          <div className="cp-field">
            <label htmlFor="s-yt">Channel</label>
            <input id="s-yt" className="cp-input" value={s.youtubeChannel} onChange={(e) => set({ youtubeChannel: e.target.value })} placeholder="@yourclub" />
          </div>
          <div className="cp-field">
            <label htmlFor="s-key">Stream key</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input id="s-key" type="password" autoComplete="off" className="cp-input" value={key} onChange={(e) => setKey(e.target.value)} placeholder={s.streamKeySaved ? "•••••••• saved" : "Paste from YouTube Studio"} style={{ flex: 1 }} />
              <button
                type="button"
                className="btn"
                disabled={!key}
                onClick={() => {
                  // The key itself is never kept in the browser: in production it is sent once to the server and stored as a secret.
                  setKey("");
                  act("Saved stream key", updateSettings({ streamKeySaved: true }));
                }}
              >
                Save
              </button>
            </div>
            <span className="muted" style={{ fontSize: 12 }}>Stored as a secret on the server. Nobody can read it back, including staff.</span>
          </div>
        </div>
      </div>

      {demo && (
        <>
          <Section title="Demo data" />
          <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span className="muted" style={{ fontSize: 13.5 }}>Put the sample 88 Winter Open back the way it started.</span>
            <button type="button" className="btn" onClick={reset}>Reset demo data</button>
          </div>
        </>
      )}
    </div>
  );
}
