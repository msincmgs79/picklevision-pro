// State updaters for the Director Desk. Each returns a new DeskState and is
// passed to `act()` from store.tsx, which logs it and offers Undo.
import { advanceWinner, buildSchedule, generateDraw, refCode, uid } from "./engine";
import type { DeskDivision, DeskEvent, DeskMatch, DeskPlayer, DeskState, Entry, StaffRole } from "./types";

type U = (s: DeskState) => DeskState;

const mapMatch = (id: string, fn: (m: DeskMatch) => DeskMatch): U => (s) => ({
  ...s,
  matches: s.matches.map((m) => (m.id === id ? fn(m) : m)),
});

const mapEvent = (id: string, fn: (e: DeskEvent) => DeskEvent): U => (s) => ({
  ...s,
  events: s.events.map((e) => (e.id === id ? fn(e) : e)),
});

/** Assign a court, make a referee code, mark the match called. */
export const callToCourt = (matchId: string, courtId: string): U => (s) => {
  const court = s.courts.find((c) => c.id === courtId);
  return mapMatch(matchId, (m) => ({ ...m, courtId, status: "called", refCode: m.refCode ?? refCode(), scorer: court?.scorer }))(s);
};

export const setMatchStatus = (matchId: string, status: DeskMatch["status"]): U => (s) => {
  const next = mapMatch(matchId, (m) => ({ ...m, status, games: status === "live" && !m.games.length ? [[0, 0]] : m.games }))(s);
  if (status !== "final") return next;
  const done = next.matches.find((m) => m.id === matchId)!;
  return { ...next, matches: advanceWinner(next.matches, { ...done, refCode: undefined }).map((m) => (m.id === matchId ? { ...m, refCode: undefined } : m)) };
};

export const correctScore = (matchId: string, games: [number, number][], finish: boolean): U => (s) => {
  const next = mapMatch(matchId, (m) => ({ ...m, games, disputed: false, status: finish ? "final" : m.status }))(s);
  return finish ? setMatchStatus(matchId, "final")(next) : next;
};

export const recordForfeit = (matchId: string, side: "A" | "B"): U => (s) => {
  const next = mapMatch(matchId, (m) => ({ ...m, forfeit: side, status: "final", disputed: false }))(s);
  const m = next.matches.find((x) => x.id === matchId)!;
  return { ...next, matches: advanceWinner(next.matches, m) };
};

export const resolveDispute = (matchId: string): U => mapMatch(matchId, (m) => ({ ...m, disputed: false }));
export const flagDispute = (matchId: string): U => mapMatch(matchId, (m) => ({ ...m, disputed: true }));

export const newRefCode = (matchId: string): U => mapMatch(matchId, (m) => ({ ...m, refCode: refCode() }));

export const setScorer = (courtId: string, name: string | undefined): U => (s) => ({
  ...s,
  courts: s.courts.map((c) => (c.id === courtId ? { ...c, scorer: name, scorerOnline: name ? true : undefined } : c)),
  matches: s.matches.map((m) => (m.courtId === courtId && m.status !== "final" ? { ...m, scorer: name } : m)),
});

export const moveMatch = (matchId: string, courtId: string, startsAt?: string): U =>
  mapMatch(matchId, (m) => ({ ...m, courtId, startsAt: startsAt ?? m.startsAt }));

// ---------- Events ----------

export const saveEvent = (ev: DeskEvent): U => (s) =>
  s.events.some((e) => e.id === ev.id) ? mapEvent(ev.id, () => ev)(s) : { ...s, events: [ev, ...s.events] };

export const copyEvent = (id: string): U => (s) => {
  const src = s.events.find((e) => e.id === id);
  if (!src) return s;
  const copy: DeskEvent = {
    ...src,
    id: uid("ev"),
    name: `${src.name} (copy)`,
    status: "draft",
    drawsPublished: [],
    schedulePublished: false,
    divisions: src.divisions.map((d) => ({ ...d, id: uid("div") })),
  };
  return { ...s, events: [copy, ...s.events] };
};

export const deleteEvent = (id: string): U => (s) => ({
  ...s,
  events: s.events.filter((e) => e.id !== id),
  entries: s.entries.filter((e) => e.eventId !== id),
  matches: s.matches.filter((m) => m.eventId !== id),
});

export const setEventStatus = (id: string, status: DeskEvent["status"]): U => mapEvent(id, (e) => ({ ...e, status }));

// ---------- Players and entries ----------

export const addPlayers = (players: DeskPlayer[], entries: Entry[]): U => (s) => ({
  ...s,
  players: [...s.players, ...players.filter((p) => !s.players.some((x) => x.id === p.id))],
  entries: [...s.entries, ...entries],
});

export const updatePlayer = (p: DeskPlayer): U => (s) => ({ ...s, players: s.players.map((x) => (x.id === p.id ? p : x)) });

export const mergePlayers = (keepId: string, dropId: string): U => (s) => ({
  ...s,
  players: s.players.filter((p) => p.id !== dropId),
  entries: s.entries.map((e) => ({ ...e, playerIds: e.playerIds.map((p) => (p === dropId ? keepId : p)) })),
});

export const updateEntry = (id: string, patch: Partial<Entry>): U => (s) => ({
  ...s,
  entries: s.entries.map((e) => (e.id === id ? { ...e, ...patch } : e)),
});

export const removeEntry = (id: string): U => (s) => ({ ...s, entries: s.entries.filter((e) => e.id !== id) });

/** Join two single-player doubles entries into one team. */
export const pairEntries = (keepId: string, joinId: string): U => (s) => {
  const join = s.entries.find((e) => e.id === joinId);
  if (!join) return s;
  return {
    ...s,
    entries: s.entries
      .filter((e) => e.id !== joinId)
      .map((e) => (e.id === keepId ? { ...e, playerIds: [...e.playerIds, ...join.playerIds].slice(0, 2), paid: e.paid && join.paid } : e)),
  };
};

export const invitePlayers = (ids: string[]): U => (s) => ({
  ...s,
  players: s.players.map((p) => (ids.includes(p.id) ? { ...p, invited: true } : p)),
});

// ---------- Draws ----------

export const setSeeds = (orderedEntryIds: string[]): U => (s) => ({
  ...s,
  entries: s.entries.map((e) => {
    const i = orderedEntryIds.indexOf(e.id);
    return i === -1 ? e : { ...e, seed: i + 1 };
  }),
});

export const makeDraw = (eventId: string, divisionId: string): U => (s) => {
  const ev = s.events.find((e) => e.id === eventId);
  const div = ev?.divisions.find((d) => d.id === divisionId);
  if (!ev || !div) return s;
  const { matches } = generateDraw(s, ev, div);
  return {
    ...s,
    matches: [...s.matches.filter((m) => !(m.eventId === eventId && m.divisionId === divisionId)), ...matches],
  };
};

export const publishDraw = (eventId: string, divisionId: string, on: boolean): U =>
  mapEvent(eventId, (e) => ({
    ...e,
    drawsPublished: on ? Array.from(new Set([...e.drawsPublished, divisionId])) : e.drawsPublished.filter((d) => d !== divisionId),
    status: on && e.status === "draft" ? "published" : e.status,
  }));

// ---------- Schedule ----------

export const autoSchedule = (eventId: string): U => (s) => {
  const ev = s.events.find((e) => e.id === eventId);
  if (!ev) return s;
  const placed = buildSchedule(s, ev);
  const byId = new Map(placed.map((m) => [m.id, m]));
  return { ...s, matches: s.matches.map((m) => byId.get(m.id) ?? m) };
};

export const publishSchedule = (eventId: string, on: boolean): U => mapEvent(eventId, (e) => ({ ...e, schedulePublished: on }));

// ---------- Staff, screens, settings ----------

export const inviteStaff = (name: string, email: string, role: StaffRole): U => (s) => ({
  ...s,
  staff: [...s.staff, { id: uid("st"), name, email, role, status: "invited" }],
});
export const setStaffRole = (id: string, role: StaffRole): U => (s) => ({ ...s, staff: s.staff.map((x) => (x.id === id ? { ...x, role } : x)) });
export const removeStaff = (id: string): U => (s) => ({ ...s, staff: s.staff.filter((x) => x.id !== id) });

export const updateScreen = (id: string, patch: Partial<DeskState["screens"][number]>): U => (s) => ({
  ...s,
  screens: s.screens.map((x) => (x.id === id ? { ...x, ...patch } : x)),
});
export const addScreen = (name: string, pairCode: string): U => (s) => ({
  ...s,
  screens: [...s.screens, { id: uid("tv"), name, pairCode: pairCode.toUpperCase(), shows: "show", online: true }],
});
export const removeScreen = (id: string): U => (s) => ({ ...s, screens: s.screens.filter((x) => x.id !== id) });

export const setStreaming = (matchId: string, on: boolean): U => mapMatch(matchId, (m) => ({ ...m, streaming: on }));

export const updateSettings = (patch: Partial<DeskState["settings"]>): U => (s) => ({ ...s, settings: { ...s.settings, ...patch } });

export const updateCourt = (id: string, patch: Partial<DeskState["courts"][number]>): U => (s) => ({
  ...s,
  courts: s.courts.map((c) => (c.id === id ? { ...c, ...patch } : c)),
});
export const addCourt = (): U => (s) => {
  const n = Math.max(0, ...s.courts.map((c) => c.number)) + 1;
  return { ...s, courts: [...s.courts, { id: uid("c"), number: n, name: `Court ${n}`, hasCamera: false }] };
};

export const dismiss = (key: string): U => (s) => ({ ...s, dismissed: [...s.dismissed, key] });

export const newDivision = (code: string, name: string, doubles: boolean, format: DeskDivision["format"]): DeskDivision => ({
  id: uid("div"),
  code,
  name,
  format,
  bestOf: format === "sideout11" ? 3 : 1,
  drawType: "single_elim",
  cap: 16,
  doubles,
});
