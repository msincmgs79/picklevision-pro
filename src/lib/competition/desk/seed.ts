// Starting data for the Director Desk demo: the 88 Winter Open from the
// Competition sample data, a draft ladder event and a finished event.
import * as S from "../sampleData";
import type { DeskEvent, DeskMatch, DeskPlayer, DeskState, Entry } from "./types";

export const DESK_VERSION = 2;

const winterOpen: DeskEvent = {
  id: S.event.id,
  name: S.event.name,
  startDate: "2026-12-20",
  endDate: "2026-12-21",
  status: "live",
  courtIds: S.courts.slice(0, 6).map((c) => c.id),
  fee: 900,
  divisions: [
    { id: "md35", code: "MD 3.5", name: "Men's Doubles 3.5", format: "sideout11", bestOf: 3, drawType: "single_elim", cap: 16, doubles: true, maxRating: 3.75 },
    { id: "wd30", code: "WD 3.0", name: "Women's Doubles 3.0", format: "sideout11", bestOf: 3, drawType: "single_elim", cap: 16, doubles: true, maxRating: 3.25 },
    { id: "mx40", code: "Mixed 4.0", name: "Mixed Doubles 4.0", format: "sideout11", bestOf: 3, drawType: "pools_to_bracket", cap: 16, doubles: true, maxRating: 4.25 },
    { id: "sgl", code: "Singles", name: "Open Singles", format: "rally21", bestOf: 1, drawType: "round_robin", cap: 8, doubles: false },
  ],
  drawsPublished: ["md35", "wd30"],
  schedulePublished: true,
  firstStart: "08:20",
  slotMinutes: 40,
  restMinutes: 20,
};

const newYearLadder: DeskEvent = {
  id: "ny-ladder-2027",
  name: "88 New Year Ladder",
  startDate: "2027-01-10",
  endDate: "2027-01-10",
  status: "draft",
  courtIds: ["c1", "c2", "c3", "c4"],
  fee: 300,
  divisions: [
    { id: "lad-a", code: "Ladder 3.0–3.5", name: "Ladder 3.0–3.5", format: "rally15", bestOf: 1, drawType: "round_robin", cap: 20, doubles: true, maxRating: 3.5 },
  ],
  drawsPublished: [],
  schedulePublished: false,
  firstStart: "18:00",
  slotMinutes: 20,
  restMinutes: 10,
  entryCode: "NYL88K",
  entryCodeOn: true,
};

const autumnClassic: DeskEvent = {
  id: "autumn-classic-2026",
  name: "88 Autumn Classic",
  startDate: "2026-10-18",
  endDate: "2026-10-18",
  status: "finished",
  courtIds: ["c1", "c2", "c3", "c4", "c5", "c6"],
  fee: 800,
  divisions: [
    { id: "ac-md", code: "MD 3.5", name: "Men's Doubles 3.5", format: "sideout11", bestOf: 3, drawType: "single_elim", cap: 16, doubles: true },
  ],
  drawsPublished: ["ac-md"],
  schedulePublished: true,
  firstStart: "08:30",
  slotMinutes: 40,
  restMinutes: 20,
};

const DIV_OF_TEAM: Record<string, string> = {};
S.matches.forEach((m) => {
  [m.teamA, m.teamB].forEach((t) => {
    if (S.teams.some((x) => x.id === t)) DIV_OF_TEAM[t] = m.divisionId;
  });
});

const NOT_HERE = new Set(["chen-kim"]);

// Fixed sample codes so screenshots and tests are repeatable.
const claimCodeFor = (id: string) => (id.toUpperCase().replace(/[^A-Z]/g, "").replace(/[IOL]/g, "X") + "ZZZZZZ").slice(0, 4) + "77";

export function seedState(): DeskState {
  const players: DeskPlayer[] = S.players.map((p) => ({
    id: p.id,
    name: p.name,
    dupr: p.dupr,
    duprId: p.id === "lee" ? "DUPR-7KX42" : undefined,
    pvUserId: p.pvUserId,
    claimCode: claimCodeFor(p.id),
    gender: ["nakamura", "suzuki", "wichai", "ito", "chen", "araya", "reyes", "sato"].includes(p.id) ? "F" : "M",
  }));
  const entries: Entry[] = S.teams
    .filter((t) => DIV_OF_TEAM[t.id])
    .map((t, i) => ({
      id: t.id,
      eventId: winterOpen.id,
      divisionId: DIV_OF_TEAM[t.id],
      playerIds: t.playerIds,
      paid: t.id !== "novak-silva",
      checkedIn: !NOT_HERE.has(t.id),
      seed: i + 1,
    }));
  const matches: DeskMatch[] = S.matches.map((m) => ({
    ...m,
    refCode: m.status === "live" || m.status === "warmup" || m.status === "called" ? String(400000 + (m.courtId ? Number(m.courtId.slice(1)) * 1111 : 0)) : undefined,
    disputed: false,
  }));
  return {
    version: DESK_VERSION,
    events: [winterOpen, newYearLadder, autumnClassic],
    players,
    entries,
    matches,
    courts: S.courts.map((c) => ({ ...c })),
    staff: [
      { id: "st-martin", name: "Martin", email: "owner@88pickleball.example", role: "owner", status: "active" },
      { id: "st-ploy", name: "Ploy", email: "td@88pickleball.example", role: "td", status: "active" },
      { id: "st-fon", name: "Fon", email: "desk@88pickleball.example", role: "desk", status: "invited" },
      ...["Nok", "Ben", "Joy", "Mint", "Tee"].map((n) => ({
        id: `st-${n.toLowerCase()}`,
        name: n,
        email: `${n.toLowerCase()}@88pickleball.example`,
        role: "referee" as const,
        status: "active" as const,
      })),
    ],
    screens: [
      { id: "tv1", name: "Lobby TV", pairCode: "LQ7-2KD", shows: "show", online: true },
      { id: "tv2", name: "Bar TV", pairCode: "BR4-9XT", shows: "courts", online: false },
      { id: "tv3", name: "Court 1 side", pairCode: "C19-3MM", shows: "court", court: 1, online: true },
    ],
    requests: [
      {
        id: "rq-1",
        eventId: newYearLadder.id,
        divisionId: newYearLadder.divisions[0].id,
        at: "2026-12-20T19:12:00+07:00",
        pvUserId: "sample-user-dao",
        name: "Dao Rattana",
        email: "dao@player.example",
        dupr: 3.42,
        partnerName: "Kit Somsak",
        note: "Can only play after 10am",
      },
    ],
    audit: [
      { id: "a1", at: "2026-12-20T08:05:00+07:00", who: "Ploy", what: "Published draw", detail: "MD 3.5" },
      { id: "a2", at: "2026-12-20T08:06:00+07:00", who: "Ploy", what: "Published draw", detail: "WD 3.0" },
      { id: "a3", at: "2026-12-20T09:52:00+07:00", who: "Ploy", what: "Corrected score", detail: "Court 6 · Tanaka / Reyes v Smith / Boonmee · 11–6 → 11–5" },
    ],
    settings: {
      name: S.club.name,
      shortName: S.club.shortName,
      city: S.club.city,
      brandColor: S.club.brandColor,
      poweredBy: true,
      defaultFormat: "sideout11",
      language: "both",
      youtubeChannel: "@88PickleballPattaya",
      streamKeySaved: true,
    },
    dismissed: [],
  };
}
