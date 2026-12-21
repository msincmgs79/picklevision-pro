// State updaters for the Director Desk. Each returns a new DeskState and is
// passed to `act()` from store.tsx, which logs it and offers Undo.
import { advanceWinner, buildSchedule, generateDraw, refCode, shortCode, uid } from "./engine";
import type { DeskDivision, DeskEvent, DeskMatch, DeskPlayer, DeskState, Entry, EntryRequest, StaffRole } from "./types";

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
  s.events.some((e) => e.id === ev.id)
    ? // The entry code is changed only by setEntryCode, so a settings autosave never undoes it.
      mapEvent(ev.id, (cur) => ({ ...ev, entryCode: cur.entryCode, entryCodeOn: cur.entryCodeOn, payOnline: cur.payOnline }))(s)
    : { ...s, events: [ev, ...s.events] };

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
    entryCode: undefined,
    entryCodeOn: false,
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

/** Give every player a personal claim code if they don't have one. */
const withClaimCodes = (players: DeskPlayer[]) => players.map((p) => (p.claimCode ? p : { ...p, claimCode: shortCode() }));

export const addPlayers = (players: DeskPlayer[], entries: Entry[]): U => (s) => ({
  ...s,
  players: withClaimCodes([...s.players, ...players.filter((p) => !s.players.some((x) => x.id === p.id))]),
  entries: [...s.entries, ...entries],
});

export const newClaimCode = (playerId: string, code = shortCode()): U => (s) => ({
  ...s,
  players: s.players.map((p) => (p.id === playerId ? { ...p, claimCode: code } : p)),
});

export const unlinkPlayer = (playerId: string): U => (s) => ({
  ...s,
  players: s.players.map((p) => (p.id === playerId ? { ...p, pvUserId: undefined, claimCode: shortCode() } : p)),
});

// ---------- Entry code (players enter themselves) ----------

export const setEntryCode = (eventId: string, on: boolean, fresh = false): U =>
  mapEvent(eventId, (e) => ({ ...e, entryCodeOn: on, entryCode: fresh || !e.entryCode ? shortCode() : e.entryCode }));

/** Accept a player's request: find or make the players, then add the entry. */
export const approveRequest = (reqId: string): U => (s) => {
  const r = (s.requests ?? []).find((x) => x.id === reqId);
  if (!r) return s;
  const players = [...s.players];
  const find = (name: string, email?: string, pvUserId?: string, dupr?: number) => {
    const em = email?.trim().toLowerCase();
    let p =
      (pvUserId && players.find((x) => x.pvUserId === pvUserId)) ||
      (em && players.find((x) => x.email?.toLowerCase() === em)) ||
      players.find((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (p) {
      const upd = { ...p, pvUserId: p.pvUserId || pvUserId, email: p.email || em, dupr: p.dupr ?? dupr };
      players[players.indexOf(p)] = upd;
      return upd;
    }
    p = { id: uid("pl"), name: name.trim(), email: em, pvUserId, dupr };
    players.push(p);
    return p;
  };
  const a = find(r.name, r.email, r.pvUserId, r.dupr);
  const b = r.partnerName?.trim() ? find(r.partnerName, r.partnerEmail, undefined, r.partnerDupr) : undefined;
  const entry: Entry = { id: uid("en"), eventId: r.eventId, divisionId: r.divisionId, playerIds: [a.id, ...(b ? [b.id] : [])], paid: !!r.paidOnline, paidOnline: r.paidOnline, checkedIn: false };
  return { ...s, players: withClaimCodes(players), entries: [...s.entries, entry], requests: (s.requests ?? []).filter((x) => x.id !== reqId) };
};

export const setPayOnline = (eventId: string, on: boolean): U => mapEvent(eventId, (e) => ({ ...e, payOnline: on }));

export const setCourtYoutube = (courtId: string, url: string): U => (s) => ({
  ...s,
  courts: s.courts.map((c) => (c.id === courtId ? { ...c, youtube: url.trim() || undefined } : c)),
});

export const declineRequest = (reqId: string): U => (s) => ({ ...s, requests: (s.requests ?? []).filter((x) => x.id !== reqId) });

/** Demo mode only: what the SQL function request_entry does in live mode. */
export const addRequest = (r: EntryRequest): U => (s) => ({ ...s, requests: [...(s.requests ?? []), r] });

// Account link and claim code change only through their own actions, so saving
// the edit form never undoes a link a player made a moment ago.
export const updatePlayer = (p: DeskPlayer): U => (s) => ({
  ...s,
  players: s.players.map((x) => (x.id === p.id ? { ...p, pvUserId: x.pvUserId, claimCode: x.claimCode } : x)),
});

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
