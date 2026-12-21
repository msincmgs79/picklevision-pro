"use client";

import { useState } from "react";
import { useDesk } from "../../../../lib/competition/desk/store";
import { entryLabel } from "../../../../lib/competition/desk/engine";
import { addScreen, removeScreen, setCourtYoutube, setStreaming, updateScreen } from "../../../../lib/competition/desk/actions";
import { DeskHead, Section } from "../../../../components/desk/ui";
import { youtubeEmbed } from "../../../../lib/competition/youtube";
import type { ScreenKind } from "../../../../lib/competition/desk/types";

const SHOWS: { v: ScreenKind; l: string; path: (n?: number) => string }[] = [
  { v: "show", l: "Rotating show (live, draws, order of play)", path: () => "/tv/show" },
  { v: "courts", l: "All courts, live scores", path: () => "/tv/courts" },
  { v: "results", l: "Results board", path: () => "/tv/results" },
  { v: "court", l: "One court, big score", path: (n) => `/overlay/${n ?? 1}` },
];

export default function Screens() {
  const { state, act, notify } = useDesk();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const live = state.matches.filter((m) => m.status === "live" || m.status === "warmup" || m.status === "called");
  const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => notify("Link copied"));

  return (
    <div>
      <DeskHead eyebrow="Screens & stream" title="Venue TVs and live streams" sub="Choose what each TV shows. Changes reach the TV within seconds." />

      <div className="dk-grid2">
        <div>
          <Section title={`TVs · ${state.screens.length}`} />
          {state.screens.map((t) => {
            const show = SHOWS.find((s) => s.v === t.shows)!;
            return (
              <div key={t.id} className="dk-row" style={{ flexWrap: "wrap" }}>
                <div style={{ flex: "1 1 180px", minWidth: 0 }}>
                  <div style={{ fontWeight: 700, display: "flex", gap: 8, alignItems: "center" }}>
                    {t.name}
                    {t.online ? <span className="cp-pill good">Online</span> : <span className="cp-pill bad">Offline</span>}
                  </div>
                  <div className="cp-mono">Paired · {t.pairCode}</div>
                </div>
                <select className="cp-input dk-select" aria-label={`What ${t.name} shows`} value={t.shows} onChange={(e) => act("Changed TV", updateScreen(t.id, { shows: e.target.value as ScreenKind }), { detail: `${t.name} → ${SHOWS.find((s) => s.v === e.target.value)?.l}` })} style={{ flex: "1 1 220px" }}>
                  {SHOWS.map((s) => (
                    <option key={s.v} value={s.v}>{s.l}</option>
                  ))}
                </select>
                {t.shows === "court" && (
                  <select className="cp-input dk-select" aria-label="Court" value={t.court ?? 1} onChange={(e) => act("Changed TV", updateScreen(t.id, { court: Number(e.target.value) }), { detail: `${t.name} → Court ${e.target.value}` })}>
                    {state.courts.map((c) => (
                      <option key={c.id} value={c.number}>{c.name}</option>
                    ))}
                  </select>
                )}
                <a className="btn btn-sm" href={show.path(t.court)} target="_blank" rel="noreferrer">Preview</a>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => act("Removed TV", removeScreen(t.id), { detail: t.name })}>Remove</button>
              </div>
            );
          })}
          <form
            className="card"
            style={{ marginTop: 12 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim() || !code.trim()) return;
              act("Paired TV", addScreen(name.trim(), code.trim()), { detail: name.trim() });
              setName("");
              setCode("");
            }}
          >
            <div style={{ fontWeight: 800 }}>Add a TV</div>
            <p className="muted" style={{ fontSize: 13, margin: "4px 0 12px" }}>On the TV, open <b>{origin}/tv/show</b> in the browser. It shows a pairing code. Type it here.</p>
            <div className="dk-form">
              <div className="cp-field">
                <label htmlFor="tv-name">TV name</label>
                <input id="tv-name" className="cp-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Café TV" />
              </div>
              <div className="cp-field">
                <label htmlFor="tv-code">Pairing code</label>
                <input id="tv-code" className="cp-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABC-123" style={{ textTransform: "uppercase" }} />
              </div>
            </div>
            <button className="btn btn-primary" type="submit" style={{ marginTop: 12 }} disabled={!name.trim() || !code.trim()}>Pair TV</button>
          </form>
        </div>

        <div>
          <Section title="Live streams" />
          {live.length === 0 && <div className="dk-allgood">No matches on court.</div>}
          {live.map((m) => {
            const c = state.courts.find((x) => x.id === m.courtId);
            return (
              <div key={m.id} className="dk-row">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="cp-mono">{c?.name}{c?.hasCamera ? "" : " · no camera"}</div>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{entryLabel(state, m.teamA)} v {entryLabel(state, m.teamB)}</div>
                </div>
                <button type="button" className={"btn btn-sm" + (m.streaming ? "" : " btn-primary")} disabled={!c?.hasCamera} onClick={() => act(m.streaming ? "Stream stopped" : "Stream started", setStreaming(m.id, !m.streaming), { detail: c?.name })}>
                  {m.streaming ? "■ Stop" : "▶ Go live"}
                </button>
              </div>
            );
          })}

          <Section title="Stream a court to YouTube" />
          <ol className="muted dk-steps" style={{ fontSize: 13, margin: "0 0 10px 18px", lineHeight: 1.6 }}>
            <li>In OBS on the court PC, add the court camera, then add a <b>Browser Source</b> with the overlay link below (1920×1080). The live score sits on top of the video and updates by itself.</li>
            <li>In YouTube Studio, choose <b>Go live → Stream</b>, copy the stream key into OBS (Settings → Stream), and start streaming.</li>
            <li>Paste the YouTube link of that stream here. Fans then watch it on the court&apos;s live page, next to the score.</li>
          </ol>
          {state.courts.filter((c) => c.hasCamera).map((c) => (
            <div key={c.id} className="card" style={{ padding: 12, marginBottom: 8 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ fontWeight: 700, minWidth: 70 }}>{c.name}</span>
                <code className="muted" style={{ flex: 1, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 120 }}>{origin}/overlay/{c.number}</code>
                <button type="button" className="btn btn-sm" onClick={() => copy(`${origin}/overlay/${c.number}`)}>Copy overlay link</button>
              </div>
              <YoutubeField courtId={c.id} value={c.youtube ?? ""} onSave={(v) => act(v ? "Saved stream link" : "Removed stream link", setCourtYoutube(c.id, v), { detail: c.name })} />
            </div>
          ))}
          <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>YouTube channel: {state.settings.youtubeChannel || "not set"} · stream key {state.settings.streamKeySaved ? "saved" : "missing"} (Club settings)</p>
        </div>
      </div>
    </div>
  );
}

function YoutubeField({ courtId, value, onSave }: { courtId: string; value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  const bad = !!v.trim() && !youtubeEmbed(v);
  return (
    <form
      style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!bad) onSave(v.trim());
      }}
    >
      <input
        className="cp-input"
        aria-label="YouTube live link"
        id={`yt-${courtId}`}
        placeholder="YouTube live link, e.g. https://youtube.com/live/…"
        value={v}
        onChange={(e) => setV(e.target.value)}
        style={{ flex: "1 1 220px", minHeight: 38 }}
      />
      <button type="submit" className="btn btn-sm" disabled={bad || v.trim() === value}>
        Save
      </button>
      {bad && <span className="dk-issue" style={{ flexBasis: "100%" }}>That doesn&apos;t look like a YouTube video, live or channel link.</span>}
    </form>
  );
}
