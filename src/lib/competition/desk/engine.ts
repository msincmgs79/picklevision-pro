// Director Desk engine: seeding, draw generation, order of play and checks.
// Pure functions over DeskState so they can move server-side unchanged.
import type { DeskDivision, DeskEvent, DeskMatch, DeskState, Entry } from "./types";

export const uid = (prefix = "id") => `${prefix}-${Math.random().toString(36).slice(2, 9)}`;

export const refCode = () => String(Math.floor(100000 + Math.random() * 900000));

// No 0/O, 1/I/L, so codes read cleanly off a poster or a phone.
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
/** 6-character code for event entry and player claim codes. */
export const shortCode = () => Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join("");
/** "ABCDEF" -> "ABC-DEF" for display. */
export const showCode = (c?: string) => (c ? `${c.slice(0, 3)}-${c.slice(3)}` : "");
/** What a person typed -> stored form. */
export const cleanCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");

// ---------- Labels ----------

const surnameOf = (name: string) => name.trim().split(/\s+/).slice(-1)[0] ?? name;

export function entryLabel(s: DeskState, idOrLabel: string): string {
  const e = s.entries.find((x) => x.id === idOrLabel);
  if (!e) return idOrLabel;
  const names = e.playerIds.map((pid) => s.players.find((p) => p.id === pid)?.name ?? "?");
  if (names.length === 1 && e.playerIds.length === 1) {
    const div = findDivision(s, e.divisionId);
    return div?.doubles ? `${surnameOf(names[0])} / (needs partner)` : names[0];
  }
  return names.map(surnameOf).join(" / ");
}

export function entryRating(s: DeskState, e: Entry): number {
  const r = e.playerIds.map((pid) => s.players.find((p) => p.id === pid)?.dupr).filter((x): x is number => typeof x === "number");
  return r.length ? r.reduce((a, b) => a + b, 0) / r.length : 0;
}

export function findDivision(s: DeskState, divisionId: string): DeskDivision | undefined {
  for (const ev of s.events) {
    const d = ev.divisions.find((x) => x.id === divisionId);
    if (d) return d;
  }
  return undefined;
}

export const playersOf = (s: DeskState, idOrLabel: string) => s.entries.find((e) => e.id === idOrLabel)?.playerIds ?? [];

// ---------- Seeding ----------

/** Seeds by average DUPR, highest first. Keeps any seeds the TD set by hand at the top. */
export function autoSeed(s: DeskState, entries: Entry[]): Entry[] {
  return [...entries]
    .sort((a, b) => entryRating(s, b) - entryRating(s, a))
    .map((e, i) => ({ ...e, seed: i + 1 }));
}

/** Standard bracket order: 1 v 16, 8 v 9, ... so top seeds meet last. */
function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

function roundName(teamsLeft: number): { round: string; label: string } {
  if (teamsLeft === 2) return { round: "F", label: "Final" };
  if (teamsLeft === 4) return { round: "SF", label: "Semifinals" };
  if (teamsLeft === 8) return { round: "QF", label: "Quarterfinals" };
  return { round: `R${teamsLeft}`, label: `Round of ${teamsLeft}` };
}

// ---------- Draw generation ----------

function baseMatch(ev: DeskEvent, div: DeskDivision, round: string, roundLabel: string, slot: number): DeskMatch {
  return {
    id: `${div.id}-${round}-${slot}-${Math.random().toString(36).slice(2, 6)}`,
    eventId: ev.id,
    divisionId: div.id,
    round,
    roundLabel,
    startsAt: "",
    status: "scheduled",
    teamA: "TBD",
    teamB: "TBD",
    games: [],
    format: div.format,
  };
}

function singleElim(ev: DeskEvent, div: DeskDivision, seeded: Entry[], labelPrefix = ""): DeskMatch[] {
  if (seeded.length < 2) return [];
  let size = 2;
  while (size < seeded.length) size *= 2;
  const order = seedOrder(size);
  const bySeed = (n: number) => seeded[n - 1]?.id; // undefined = bye

  const rounds: DeskMatch[][] = [];
  let teamsLeft = size;
  let r = 0;
  while (teamsLeft >= 2) {
    const { round, label } = roundName(teamsLeft);
    const count = teamsLeft / 2;
    rounds.push(Array.from({ length: count }, (_, i) => baseMatch(ev, div, round, labelPrefix + label, i + 1)));
    teamsLeft /= 2;
    r++;
  }
  // Wire winners forward and name placeholders.
  rounds.forEach((ms, ri) => {
    const next = rounds[ri + 1];
    ms.forEach((m, i) => {
      if (!next) return;
      const target = next[Math.floor(i / 2)];
      m.toMatch = target.id;
      m.toSlot = i % 2 === 0 ? "A" : "B";
      const placeholder = `Winner ${m.round} ${i + 1}`;
      if (m.toSlot === "A") target.teamA = placeholder;
      else target.teamB = placeholder;
    });
  });
  // Fill round one; a bye sends the team straight to round two.
  const first = rounds[0];
  const out: DeskMatch[] = [];
  first.forEach((m, i) => {
    const a = bySeed(order[i * 2]);
    const b = bySeed(order[i * 2 + 1]);
    if (a && b) {
      m.teamA = a;
      m.teamB = b;
      out.push(m);
    } else {
      const through = a ?? b;
      const target = rounds[1]?.find((x) => x.id === m.toMatch);
      if (target && through) {
        if (m.toSlot === "A") target.teamA = through;
        else target.teamB = through;
      }
    }
  });
  return [...out, ...rounds.slice(1).flat()];
}

/** Circle-method round robin inside one pool. */
function roundRobin(ev: DeskEvent, div: DeskDivision, ids: string[], pool: string): DeskMatch[] {
  const list = ids.length % 2 ? [...ids, "BYE"] : [...ids];
  const n = list.length;
  const out: DeskMatch[] = [];
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (a !== "BYE" && b !== "BYE") {
        const m = baseMatch(ev, div, `RR${r + 1}`, `${pool} · Round ${r + 1}`, out.length + 1);
        m.teamA = a;
        m.teamB = b;
        m.pool = pool;
        out.push(m);
      }
    }
    list.splice(1, 0, list.pop()!);
  }
  return out;
}

/** Snake-seeds entries into pools of about four. */
function makePools(seeded: Entry[], poolSize = 4): string[][] {
  const count = Math.max(1, Math.round(seeded.length / poolSize));
  const pools: string[][] = Array.from({ length: count }, () => []);
  seeded.forEach((e, i) => {
    const row = Math.floor(i / count);
    const col = row % 2 === 0 ? i % count : count - 1 - (i % count);
    pools[col].push(e.id);
  });
  return pools;
}

export const poolName = (i: number) => `Pool ${String.fromCharCode(65 + i)}`;

export function generateDraw(s: DeskState, ev: DeskEvent, div: DeskDivision): { matches: DeskMatch[]; seeded: Entry[] } {
  const entries = s.entries.filter((e) => e.divisionId === div.id && e.eventId === ev.id);
  const ready = entries.filter((e) => e.playerIds.length === (div.doubles ? 2 : 1));
  const seeded = [...ready].sort((a, b) => (a.seed ?? 999) - (b.seed ?? 999));
  if (div.drawType === "round_robin") {
    return { seeded, matches: roundRobin(ev, div, seeded.map((e) => e.id), "Pool A") };
  }
  if (div.drawType === "pools_to_bracket") {
    const pools = makePools(seeded);
    const poolMatches = pools.flatMap((ids, i) => roundRobin(ev, div, ids, poolName(i)));
    // Top two of each pool go to a bracket, crossed so pool winners meet runners-up.
    const qualifiers: Entry[] = [];
    pools.forEach((_, i) => qualifiers.push({ id: `${poolName(i)} #1`, eventId: ev.id, divisionId: div.id, playerIds: [], paid: true, checkedIn: true }));
    for (let i = pools.length - 1; i >= 0; i--) qualifiers.push({ id: `${poolName(i)} #2`, eventId: ev.id, divisionId: div.id, playerIds: [], paid: true, checkedIn: true });
    const bracket = singleElim(ev, div, qualifiers, "Playoff · ");
    return { seeded, matches: [...poolMatches, ...bracket] };
  }
  return { seeded, matches: singleElim(ev, div, seeded) };
}

// ---------- Order of play ----------

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const pad = (n: number) => String(n).padStart(2, "0");
export const fromMin = (min: number) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;
export const isoAt = (date: string, hhmm: string) => `${date}T${hhmm}:00+07:00`;

/**
 * Greedy order of play: each match goes on the earliest free court where every
 * player has had their rest and any feeder match has finished.
 */
export function buildSchedule(s: DeskState, ev: DeskEvent, matchIds?: string[]): DeskMatch[] {
  const courts = s.courts.filter((c) => ev.courtIds.includes(c.id));
  if (!courts.length) return [];
  const pending = s.matches.filter(
    (m) => m.eventId === ev.id && m.status === "scheduled" && (!matchIds || matchIds.includes(m.id))
  );
  const rank = (m: DeskMatch) => {
    if (m.round.startsWith("RR")) return Number(m.round.slice(2));
    const order = ["R64", "R32", "R16", "QF", "SF", "F"];
    const i = order.indexOf(m.round);
    return 100 + (i === -1 ? 0 : i);
  };
  pending.sort((a, b) => rank(a) - rank(b) || a.divisionId.localeCompare(b.divisionId));

  const start = toMin(ev.firstStart);
  const courtFree = new Map(courts.map((c) => [c.id, start]));
  const playerFree = new Map<string, number>();
  const matchEnd = new Map<string, number>();
  const feeders = new Map<string, string[]>();
  s.matches.forEach((m) => {
    if (m.toMatch) feeders.set(m.toMatch, [...(feeders.get(m.toMatch) ?? []), m.id]);
  });

  const out: DeskMatch[] = [];
  for (const m of pending) {
    const people = [...playersOf(s, m.teamA), ...playersOf(s, m.teamB)];
    const ready = Math.max(
      start,
      ...people.map((p) => playerFree.get(p) ?? start),
      ...(feeders.get(m.id) ?? []).map((f) => (matchEnd.get(f) ?? start) + ev.restMinutes)
    );
    let best = courts[0].id;
    let bestAt = Infinity;
    courts.forEach((c) => {
      const at = Math.max(courtFree.get(c.id)!, ready);
      if (at < bestAt) {
        bestAt = at;
        best = c.id;
      }
    });
    const end = bestAt + ev.slotMinutes;
    courtFree.set(best, end);
    people.forEach((p) => playerFree.set(p, end + ev.restMinutes));
    matchEnd.set(m.id, end);
    out.push({ ...m, courtId: best, startsAt: isoAt(ev.startDate, fromMin(bestAt)) });
  }
  return out;
}

/** Players booked into two matches that overlap. */
export function scheduleClashes(s: DeskState, ev: DeskEvent): string[] {
  const ms = s.matches.filter((m) => m.eventId === ev.id && m.startsAt && m.status !== "final");
  const out: string[] = [];
  for (let i = 0; i < ms.length; i++) {
    for (let j = i + 1; j < ms.length; j++) {
      const a = ms[i];
      const b = ms[j];
      const ta = new Date(a.startsAt).getTime();
      const tb = new Date(b.startsAt).getTime();
      if (Math.abs(ta - tb) >= ev.slotMinutes * 60000) continue;
      const pa = [...playersOf(s, a.teamA), ...playersOf(s, a.teamB)];
      const both = [...playersOf(s, b.teamA), ...playersOf(s, b.teamB)].filter((p) => pa.includes(p));
      both.forEach((p) => {
        const name = s.players.find((x) => x.id === p)?.name ?? p;
        const ca = s.courts.find((c) => c.id === a.courtId)?.number;
        const cb = s.courts.find((c) => c.id === b.courtId)?.number;
        out.push(`${name} is on court ${ca ?? "?"} and court ${cb ?? "?"} at ${a.startsAt.slice(11, 16)}`);
      });
    }
  }
  return out;
}

// ---------- Results ----------

export function matchWinner(m: DeskMatch): "A" | "B" | undefined {
  if (m.forfeit) return m.forfeit === "A" ? "B" : "A";
  if (m.status !== "final") return undefined;
  const a = m.games.filter(([x, y]) => x > y).length;
  const b = m.games.filter(([x, y]) => y > x).length;
  return a === b ? undefined : a > b ? "A" : "B";
}

/** Writes a finished match's winner into the next round's slot. */
export function advanceWinner(matches: DeskMatch[], m: DeskMatch): DeskMatch[] {
  const w = matchWinner(m);
  if (!w || !m.toMatch) return matches;
  const team = w === "A" ? m.teamA : m.teamB;
  return matches.map((x) => (x.id === m.toMatch ? { ...x, [m.toSlot === "A" ? "teamA" : "teamB"]: team } : x));
}

export type EventStep = "setup" | "players" | "draws" | "schedule" | "run" | "results";

export const STEPS: { key: EventStep; label: string; path: string }[] = [
  { key: "setup", label: "Setup", path: "" },
  { key: "players", label: "Players", path: "/players" },
  { key: "draws", label: "Draws", path: "/draws" },
  { key: "schedule", label: "Schedule", path: "/schedule" },
  { key: "run", label: "Run", path: "/run" },
  { key: "results", label: "Results", path: "/results" },
];

/** Per step: done, plus the first problem blocking the next step. */
export function stepStatus(s: DeskState, ev: DeskEvent): Record<EventStep, { done: boolean; warn?: string }> {
  const entries = s.entries.filter((e) => e.eventId === ev.id);
  const ms = s.matches.filter((m) => m.eventId === ev.id);
  const needPartner = entries.filter((e) => {
    const d = ev.divisions.find((x) => x.id === e.divisionId);
    return d?.doubles && e.playerIds.length < 2;
  }).length;
  const unpaid = entries.filter((e) => !e.paid).length;
  const unscheduled = ms.filter((m) => !m.startsAt && m.status !== "final").length;
  const clashes = scheduleClashes(s, ev).length;
  const live = ms.filter((m) => m.status === "live").length;
  const disputed = ms.filter((m) => m.disputed).length;
  const finals = ms.filter((m) => m.status === "final").length;
  return {
    setup: { done: ev.divisions.length > 0 && ev.courtIds.length > 0, warn: ev.courtIds.length ? undefined : "No courts chosen" },
    players: {
      done: entries.length > 0 && needPartner === 0,
      warn: needPartner ? `${needPartner} ${needPartner === 1 ? "entry needs" : "entries need"} a partner` : unpaid ? `${unpaid} unpaid` : undefined,
    },
    draws: {
      done: ev.divisions.length > 0 && ev.divisions.every((d) => ev.drawsPublished.includes(d.id)),
      warn: ev.drawsPublished.length < ev.divisions.length ? `${ev.divisions.length - ev.drawsPublished.length} draw(s) not published` : undefined,
    },
    schedule: {
      done: ms.length > 0 && unscheduled === 0 && ev.schedulePublished,
      warn: clashes ? `${clashes} player clash${clashes > 1 ? "es" : ""}` : unscheduled ? `${unscheduled} matches without a court` : undefined,
    },
    run: { done: ev.status === "finished" || (ms.length > 0 && finals === ms.length), warn: disputed ? `${disputed} disputed score` : live ? `${live} live now` : undefined },
    results: { done: ev.status === "finished" },
  };
}
