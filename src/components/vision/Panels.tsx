"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  SHOT_FLASH_S,
  TEAM_COLOR,
  ballDataOk,
  shotLabel,
  countUpTo,
  fmtClock,
  type Derived,
  type VisionPlayer,
  type VisionRally,
  type VisionTimeline,
} from "../../lib/vision";

const MAX_GAUGE = 20; // km/h at full arc

export function RallyCard({ tl, t, inPlay, rally, next, names = {} }: { tl: VisionTimeline; t: number; inPlay: boolean; rally: VisionRally | null; next: VisionRally | null; names?: Record<string, string> }) {
  const shotsSoFar = inPlay && rally ? tl.hits.filter((h) => h.rally === rally.n && h.t <= t) : [];
  const teamOf = (pid: string) => tl.players.find((p) => p.id === pid)?.team || "A";
  const last = shotsSoFar[shotsSoFar.length - 1];
  const current = last && t - last.t <= SHOT_FLASH_S ? last : null;
  const who = (pid: string) => {
    const n = names[pid] || tl.players.find((p) => p.id === pid)?.name;
    return n && n !== pid ? `${pid} ${n.split(" ")[0]}` : pid;
  };
  if (!tl.rallies.length || !ballDataOk(tl)) {
    return (
      <div className="mv-card mv-rally">
        <div>
          <div className="state">Playback</div>
          <div className="mv-sub">
            Not enough ball data in this video for rallies and shots. Player speed, distance and heatmaps still work.
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className={`mv-card mv-rally ${inPlay ? "live" : "brk"}`}>
      <div className="num">{String(rally?.n ?? 0).padStart(2, "0")}</div>
      <div style={{ minWidth: 0 }}>
        <div className="mv-sub" style={{ textTransform: "uppercase", letterSpacing: ".14em", fontSize: 10, fontWeight: 700 }}>Rally · beta</div>
        <div className="state">{inPlay ? "In play" : rally ? "Between points" : "Warm-up"}</div>
        <div className="mv-sub">
          {inPlay && rally ? `${fmtClock(t - rally.start)} · ${shotsSoFar.length} shot${shotsSoFar.length === 1 ? "" : "s"}` : next ? `Next rally in ${Math.max(0, next.start - t).toFixed(0)} s` : rally ? `${rally.shots} shots last rally` : ""}
        </div>
        {inPlay && current && (
          <div className="mv-now" key={current.t} aria-live="polite">
            <b>{shotLabel(current.type)}</b>
            <span className="tag" style={{ background: TEAM_COLOR[teamOf(current.p) as "A" | "B"] }}>
              {who(current.p)}
            </span>
          </div>
        )}
        {inPlay && (
          <div className="mv-shots">
            {shotsSoFar.map((h, i) => (
              <i key={i} style={{ background: TEAM_COLOR[teamOf(h.p) as "A" | "B"] }} title={`${shotLabel(h.type)} · ${h.p}`} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Gauge({ value, color }: { value: number; color: string }) {
  const frac = Math.max(0, Math.min(1, value / MAX_GAUGE));
  const r = 28;
  const len = Math.PI * r;
  return (
    <div className="mv-gauge">
      <svg viewBox="0 0 64 34" width="100%" height="34" preserveAspectRatio="xMidYMax meet">
        <path d="M4 32 A28 28 0 0 1 60 32" fill="none" stroke="#25304b" strokeWidth="5" strokeLinecap="round" />
        <path d="M4 32 A28 28 0 0 1 60 32" fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${len * frac} ${len}`} style={{ transition: "stroke-dasharray .3s" }} />
      </svg>
      <b>
        {value.toFixed(1)}
        <small>km/h</small>
      </b>
    </div>
  );
}

export function PlayerCards({ tl, d, idx, t, names }: { tl: VisionTimeline; d: Derived; idx: number; t: number; names: Record<string, string> }) {
  return (
    <div className="mv-card mv-players-card">
      <h3>Players</h3>
      <div className="mv-note" style={{ marginTop: -4, marginBottom: 8 }}>
        Running speed of each player right now, plus distance covered and shots so far.
      </div>
      <div className="mv-players">
        {tl.players.map((p) => {
          const s = tl.series[p.id];
          const col = TEAM_COLOR[p.team];
          const shots = countUpTo(d.hitTimes[p.id] || [], t);
          return (
            <div className="mv-player" key={p.id}>
              {p.photo ? <img src={p.photo} alt={p.name} /> : <div className="ph" />}
              <div style={{ minWidth: 0 }}>
                <div className="nm">
                  <span className="tag" style={{ background: col }}>{p.id}</span>
                  {names[p.slot] || p.name}
                </div>
                <div title="How fast this player is moving right now (not the ball)">
                  <Gauge value={s?.v[idx] || 0} color={col} />
                </div>
                <div className="stats">
                  <span>{Math.round(s?.d[idx] || 0)} m</span>
                  <span>{shots} shot{shots === 1 ? "" : "s"}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Top-down court (20 x 44 ft), far baseline at the top, like the video.
export function CourtHeatmap({ tl, idx }: { tl: VisionTimeline; idx: number }) {
  const [team, setTeam] = useState<"both" | "A" | "B">("both");
  const ref = useRef<HTMLCanvasElement | null>(null);
  const W = 220;
  const H = 440;
  const M = 18; // margin (px) around the court
  const sx = (x: number) => M + (x / 20) * (W - 2 * M);
  const sy = (y: number) => M + (y / 44) * (H - 2 * M);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#0e1a33";
    ctx.fillRect(sx(0), sy(0), sx(20) - sx(0), sy(44) - sy(0));
    // density grid per team (2 ft cells), drawn as soft blobs
    for (const tm of ["A", "B"] as const) {
      if (team !== "both" && team !== tm) continue;
      const grid = new Map<string, number>();
      let max = 0;
      for (const p of tl.players.filter((pp) => pp.team === tm)) {
        const s = tl.series[p.id];
        if (!s) continue;
        for (let i = 0; i <= idx && i < s.x.length; i++) {
          const x = s.x[i];
          const y = s.y[i];
          if (x == null || y == null) continue;
          const k = `${Math.round(x / 2)},${Math.round(y / 2)}`;
          const v = (grid.get(k) || 0) + 1;
          grid.set(k, v);
          if (v > max) max = v;
        }
      }
      if (!max) continue;
      ctx.globalCompositeOperation = "lighter";
      const rgb = tm === "A" ? "163,230,53" : "129,140,248";
      grid.forEach((v, k) => {
        const [gx, gy] = k.split(",").map(Number);
        const x = sx(gx * 2);
        const y = sy(gy * 2);
        const a = 0.12 + 0.55 * Math.sqrt(v / max);
        const g = ctx.createRadialGradient(x, y, 0, x, y, 16);
        g.addColorStop(0, `rgba(${rgb},${a})`);
        g.addColorStop(1, `rgba(${rgb},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(x - 16, y - 16, 32, 32);
      });
      ctx.globalCompositeOperation = "source-over";
    }
    // lines
    ctx.strokeStyle = "rgba(232,237,247,.85)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(sx(0), sy(0), sx(20) - sx(0), sy(44) - sy(0));
    const line = (x1: number, y1: number, x2: number, y2: number) => {
      ctx.beginPath();
      ctx.moveTo(sx(x1), sy(y1));
      ctx.lineTo(sx(x2), sy(y2));
      ctx.stroke();
    };
    line(0, 15, 20, 15);
    line(0, 29, 20, 29);
    line(10, 0, 10, 15);
    line(10, 29, 10, 44);
    ctx.strokeStyle = "#a3e635";
    ctx.lineWidth = 2.5;
    line(-0.8, 22, 20.8, 22);
    // live player dots
    for (const p of tl.players) {
      const s = tl.series[p.id];
      const x = s?.x[idx];
      const y = s?.y[idx];
      if (x == null || y == null) continue;
      ctx.beginPath();
      ctx.arc(sx(x), sy(y), 7, 0, Math.PI * 2);
      ctx.fillStyle = "#0a0e1a";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = TEAM_COLOR[p.team];
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.font = "bold 8px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(p.id, sx(x), sy(y) + 0.5);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tl, idx, team]);

  return (
    <div className="mv-card mv-heat">
      <h3>
        Court heatmap
        <span style={{ display: "flex", gap: 4 }}>
          {(["both", "A", "B"] as const).map((k) => (
            <button key={k} className={`mv-chip ${k === "B" ? "b" : ""} ${team === k ? "on" : ""}`} onClick={() => setTeam(k)}>
              {k === "both" ? "Both" : `Team ${k}`}
            </button>
          ))}
        </span>
      </h3>
      <div style={{ display: "flex", justifyContent: "center" }}>
        <canvas ref={ref} width={W} height={H} style={{ width: "100%", maxWidth: 230, height: "auto" }} />
      </div>
    </div>
  );
}

export function MatchFlow({ tl, t, onSeek }: { tl: VisionTimeline; t: number; onSeek: (s: number) => void }) {
  const dur = tl.video.duration || 1;
  const W = 600;
  const H = 120;
  const mid = H / 2;
  const paths = useMemo(() => {
    const out: Record<string, string> = {};
    let max = 0.001;
    for (const k of ["A", "B"] as const) for (const v of tl.intensity[k] || []) max = Math.max(max, v);
    for (const k of ["A", "B"] as const) {
      const arr = tl.intensity[k] || [];
      if (!arr.length) continue;
      const step = Math.max(1, Math.floor(arr.length / 300));
      let d = `M0 ${mid}`;
      for (let i = 0; i < arr.length; i += step) {
        const x = (i / Math.max(1, arr.length - 1)) * W;
        const h = (arr[i] / max) * (mid - 6);
        d += ` L${x.toFixed(1)} ${(k === "A" ? mid - h : mid + h).toFixed(1)}`;
      }
      d += ` L${W} ${mid} Z`;
      out[k] = d;
    }
    return out;
  }, [tl, mid]);
  const x = (t / dur) * W;
  return (
    <div className="mv-card mv-flow">
      <h3>
        Match flow
        <span className="mv-legend">
          <span style={{ ["--c" as any]: TEAM_COLOR.A }}>Team A</span>
          <span style={{ ["--c" as any]: TEAM_COLOR.B }}>Team B</span>
        </span>
      </h3>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        height={H}
        preserveAspectRatio="none"
        style={{ cursor: "pointer", display: "block" }}
        onClick={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          onSeek(((e.clientX - r.left) / r.width) * dur);
        }}
      >
        {tl.rallies.map((r) => (
          <rect key={r.n} x={(r.start / dur) * W} width={Math.max(1, ((r.end - r.start) / dur) * W)} y={0} height={H} fill="rgba(255,255,255,.035)" />
        ))}
        <line x1={0} x2={W} y1={mid} y2={mid} stroke="#25304b" />
        {paths.A && <path d={paths.A} fill="rgba(163,230,53,.55)" stroke={TEAM_COLOR.A} strokeWidth={1} vectorEffect="non-scaling-stroke" />}
        {paths.B && <path d={paths.B} fill="rgba(129,140,248,.55)" stroke={TEAM_COLOR.B} strokeWidth={1} vectorEffect="non-scaling-stroke" />}
        <rect x={x} width={W - x} y={0} height={H} fill="rgba(10,14,26,.55)" />
        <line x1={x} x2={x} y1={0} y2={H} stroke="#fff" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="mv-note">Effort per team: movement speed plus shot pace. Tap to jump.</div>
    </div>
  );
}

export function ShotDNA({ tl, d, t }: { tl: VisionTimeline; d: Derived; t: number }) {
  const types = tl.shotTypes;
  const counts = { A: types.map(() => 0), B: types.map(() => 0) };
  for (const p of tl.players) {
    for (const h of d.hitTypes[p.id] || []) {
      if (h.t > t) break;
      const i = types.indexOf(h.type);
      if (i >= 0) counts[p.team][i]++;
    }
  }
  const max = Math.max(1, ...counts.A, ...counts.B);
  const R = 62;
  const cx = 100;
  const cy = 92;
  const pt = (i: number, f: number) => {
    const a = -Math.PI / 2 + (i / types.length) * Math.PI * 2;
    return [cx + Math.cos(a) * R * f, cy + Math.sin(a) * R * f];
  };
  const poly = (arr: number[]) => arr.map((v, i) => pt(i, 0.08 + 0.92 * (v / max)).map((n) => n.toFixed(1)).join(",")).join(" ");
  const tot = (k: "A" | "B") => counts[k].reduce((a, b) => a + b, 0);
  if (!ballDataOk(tl)) {
    return (
      <div className="mv-card mv-dna">
        <h3>Shot DNA</h3>
        <div className="mv-sub">Not enough ball data in this video to read shot types.</div>
      </div>
    );
  }
  return (
    <div className="mv-card mv-dna">
      <h3>Shot DNA <span className="mv-chip" title="Shot types are early AI estimates">Beta</span></h3>
      <svg viewBox="0 0 200 184" width="100%" style={{ maxHeight: 200, display: "block" }}>
        {[0.33, 0.66, 1].map((f) => (
          <polygon key={f} points={types.map((_, i) => pt(i, f).join(",")).join(" ")} fill="none" stroke="#25304b" />
        ))}
        {types.map((ty, i) => {
          const [x, y] = pt(i, 1.22);
          return (
            <text key={ty} x={x} y={y} fontSize="8.5" fill="#94a1bd" textAnchor="middle" dominantBaseline="middle" fontWeight={700}>
              {ty.toUpperCase()}
            </text>
          );
        })}
        <polygon points={poly(counts.B)} fill="rgba(129,140,248,.3)" stroke={TEAM_COLOR.B} strokeWidth={1.5} />
        <polygon points={poly(counts.A)} fill="rgba(163,230,53,.3)" stroke={TEAM_COLOR.A} strokeWidth={1.5} />
      </svg>
      <div className="mv-legend" style={{ justifyContent: "center" }}>
        <span style={{ ["--c" as any]: TEAM_COLOR.A }}>Team A · {tot("A")}</span>
        <span style={{ ["--c" as any]: TEAM_COLOR.B }}>Team B · {tot("B")}</span>
      </div>
      <div className="mv-note" style={{ textAlign: "center" }}>
        Shots up to {fmtClock(t)} · {tl.hits.filter((h) => h.type).length} in the whole match
      </div>
    </div>
  );
}

export function HeadToHead({ tl, d, idx, t }: { tl: VisionTimeline; d: Derived; idx: number; t: number }) {
  const team = (k: "A" | "B") => tl.players.filter((p) => p.team === k);
  const sum = (k: "A" | "B", f: (p: VisionPlayer) => number) => team(k).reduce((a, p) => a + f(p), 0);
  const rallyS = d.rallySecs[idx] || 0;
  const rows: { lab: string; a: number; b: number; fmt: (n: number) => string }[] = [
    { lab: "Distance", a: sum("A", (p) => tl.series[p.id]?.d[idx] || 0), b: sum("B", (p) => tl.series[p.id]?.d[idx] || 0), fmt: (n) => `${Math.round(n)} m` },
    { lab: "Top running km/h", a: Math.max(0, ...team("A").map((p) => d.topSpeed[p.id]?.[idx] || 0)), b: Math.max(0, ...team("B").map((p) => d.topSpeed[p.id]?.[idx] || 0)), fmt: (n) => n.toFixed(1) },
    { lab: "Shots", a: sum("A", (p) => countUpTo(d.hitTimes[p.id] || [], t)), b: sum("B", (p) => countUpTo(d.hitTimes[p.id] || [], t)), fmt: (n) => String(n) },
    {
      lab: "At the kitchen line",
      a: rallyS ? (sum("A", (p) => tl.series[p.id]?.kitchen[idx] || 0) / Math.max(1, team("A").length) / rallyS) * 100 : 0,
      b: rallyS ? (sum("B", (p) => tl.series[p.id]?.kitchen[idx] || 0) / Math.max(1, team("B").length) / rallyS) * 100 : 0,
      fmt: (n) => `${Math.round(n)}%`,
    },
  ];
  return (
    <div className="mv-card mv-h2h">
      <h3>Head to head</h3>
      {rows.map((r) => {
        const tot = r.a + r.b || 1;
        return (
          <div className="line" key={r.lab}>
            <div className="vals">
              <span style={{ color: TEAM_COLOR.A }}>{r.fmt(r.a)}</span>
              <span className="lab">{r.lab}</span>
              <span style={{ color: TEAM_COLOR.B }}>{r.fmt(r.b)}</span>
            </div>
            <div className="split">
              <div style={{ width: `${(r.a / tot) * 100}%`, background: TEAM_COLOR.A }} />
              <div style={{ flex: 1, background: TEAM_COLOR.B }} />
            </div>
          </div>
        );
      })}
      <div className="mv-note">Estimated from single-camera video.</div>
    </div>
  );
}
