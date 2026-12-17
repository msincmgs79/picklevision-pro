// Sample data for the 88 Winter Open, taken from the approved page mockups.
// Everything here is read through data.ts, so it can be replaced by Supabase
// queries one function at a time.
import type { Club, ClubSession, CompEvent, Court, Match, Player, Pool, Team } from "./types";

export const club: Club = {
  id: "club-88",
  slug: "88",
  name: "88 Pickleball Pattaya",
  shortName: "88 Pickleball",
  city: "Pattaya",
  brandColor: "#a3e635",
  courtCount: 8,
  poweredBy: true,
};

type P = [id: string, name: string, short: string, dupr: number, extra?: Partial<Player>];
const p = ([id, name, short, dupr, extra]: P): Player => ({
  id,
  name,
  short,
  initials: name
    .split(" ")
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase(),
  hand: "Right",
  dupr,
  winLoss: [12, 9],
  form: ["W", "L", "W", "W", "L"],
  ...extra,
});

export const players: Player[] = (
  [
    ["somchai", "Somchai Rattana", "Somchai R.", 3.58],
    [
      "lee",
      "Daniel Lee",
      "Daniel Lee",
      3.62,
      { ladder: "Ladder A", ladderRank: 4, winLoss: [41, 19], form: ["W", "W", "L", "W", "W", "W", "L", "W"], pvUserId: "demo" },
    ],
    ["martin", "Martin Sinclair", "Martin S.", 3.62],
    ["kowalski", "Piotr Kowalski", "Piotr K.", 3.48],
    ["nakamura", "Mai Nakamura", "Mai N.", 3.55],
    ["patel", "Ravi Patel", "Ravi P.", 3.41],
    ["jensen", "Tom Jensen", "Tom J.", 3.5],
    ["wong", "Kelvin Wong", "Kelvin W.", 3.44],
    ["araya", "Araya Srisuk", "Araya S.", 3.52],
    ["suzuki", "Hana Suzuki", "Hana S.", 3.39],
    ["brown", "Lucas Brown", "Lucas B.", 3.47],
    ["chaiyo", "Nok Chaiyo", "Nok C.", 3.46],
    ["wichai", "Pim Wichai", "Pim W.", 3.12],
    ["ito", "Sara Ito", "Sara I.", 3.05],
    ["garcia", "Leo Garcia", "Leo G.", 3.08],
    ["moore", "Ben Moore", "Ben M.", 3.02],
    ["chen", "Ivy Chen", "Ivy C.", 3.1],
    ["kim", "Jin Kim", "Jin K.", 3.0],
    ["novak", "Max Novak", "Max N.", 3.04],
    ["silva", "Rui Silva", "Rui S.", 2.98],
    ["tanaka", "Kenji Tanaka", "Kenji T.", 3.66],
    ["reyes", "Ana Reyes", "Ana R.", 3.51],
    ["smith", "Jack Smith", "Jack S.", 3.33],
    ["boonmee", "Chai Boonmee", "Chai B.", 3.29],
    ["okafor", "Ade Okafor", "Ade O.", 3.45],
    ["lim", "Wei Lim", "Wei L.", 3.43],
    ["dubois", "Ola Dubois", "Ola D.", 3.4],
    ["sato", "Kim Sato", "Kim S.", 3.36],
    ["haddad", "Omar Haddad", "Omar H.", 3.31],
    ["ng", "Joe Ng", "Joe N.", 3.31],
    ["ortiz", "Luis Ortiz", "Luis O.", 3.7],
    ["lee2", "Sam Lee", "Sam L.", 3.7],
  ] as P[]
).map(p);

const surname = (id: string) => {
  const pl = players.find((x) => x.id === id)!;
  return pl.name.split(" ").slice(-1)[0];
};
// Boards show surnames, except players the club knows by first name.
const FIRST_NAME = new Set(["somchai", "martin", "araya"]);
const firstOrSurname = (id: string) => (FIRST_NAME.has(id) ? players.find((x) => x.id === id)!.name.split(" ")[0] : surname(id));
const t = (a: string, b: string): Team => ({
  id: `${a}-${b}`,
  playerIds: [a, b],
  label: `${firstOrSurname(a)} / ${firstOrSurname(b)}`,
});

export const teams: Team[] = [
  t("somchai", "lee"),
  t("martin", "kowalski"),
  t("nakamura", "patel"),
  t("jensen", "wong"),
  t("araya", "suzuki"),
  t("brown", "chaiyo"),
  t("wichai", "ito"),
  t("garcia", "moore"),
  t("chen", "kim"),
  t("novak", "silva"),
  t("tanaka", "reyes"),
  t("smith", "boonmee"),
  t("okafor", "lim"),
  t("dubois", "sato"),
  t("haddad", "ng"),
  t("lee2", "ortiz"),
];

export const event: CompEvent = {
  id: "winter-open-2026",
  name: "88 Winter Open",
  dayLabel: "Day 1 · Round of 16",
  startDate: "2026-12-20",
  playerCount: 64,
  divisions: [
    { id: "md35", code: "MD 3.5", name: "Men's Doubles 3.5" },
    { id: "wd30", code: "WD 3.0", name: "Women's Doubles 3.0" },
    { id: "mx40", code: "Mixed 4.0", name: "Mixed Doubles 4.0" },
    { id: "sgl", code: "Singles", name: "Open Singles" },
  ],
};

export const courts: Court[] = [
  { id: "c1", number: 1, name: "Court 1", hasCamera: true, scorer: "Nok", scorerOnline: true },
  { id: "c2", number: 2, name: "Court 2", hasCamera: true, scorer: "Ben", scorerOnline: true },
  { id: "c3", number: 3, name: "Court 3", hasCamera: true, scorer: "Joy", scorerOnline: true },
  { id: "c4", number: 4, name: "Court 4", hasCamera: true },
  { id: "c5", number: 5, name: "Court 5", hasCamera: true, scorer: "Mint", scorerOnline: false },
  { id: "c6", number: 6, name: "Court 6", hasCamera: true, scorer: "Tee", scorerOnline: true, nextLabel: "QF at 12:30" },
  { id: "c7", number: 7, name: "Court 7", hasCamera: false, nextLabel: "Open play · from 13:00" },
  { id: "c8", number: 8, name: "Court 8", hasCamera: false, nextLabel: "Coaching clinic · 14:00" },
];

const at = (hhmm: string) => `2026-12-20T${hhmm}:00+07:00`;
const base = { eventId: event.id, format: "sideout11" as const };

export const matches: Match[] = [
  // Men's Doubles 3.5 — Round of 16
  { ...base, id: "md-r16-1", divisionId: "md35", round: "R16", roundLabel: "Round of 16", courtId: "c6", startsAt: at("09:00"), status: "final", teamA: "tanaka-reyes", teamB: "smith-boonmee", games: [[11, 5], [11, 7]] },
  { ...base, id: "md-r16-2", divisionId: "md35", round: "R16", roundLabel: "Round of 16", courtId: "c1", startsAt: at("09:00"), status: "live", teamA: "somchai-lee", teamB: "martin-kowalski", games: [[11, 6], [8, 11], [9, 7]], servingTeam: "A", serverNumber: 2, streaming: true, scorer: "Nok" },
  { ...base, id: "md-r16-3", divisionId: "md35", round: "R16", roundLabel: "Round of 16", courtId: "c2", startsAt: at("09:40"), status: "live", teamA: "nakamura-patel", teamB: "jensen-wong", games: [[4, 6]], servingTeam: "B", serverNumber: 1, streaming: true, scorer: "Ben" },
  { ...base, id: "md-r16-4", divisionId: "md35", round: "R16", roundLabel: "Round of 16", courtId: "c5", startsAt: at("09:00"), status: "live", teamA: "araya-suzuki", teamB: "brown-chaiyo", games: [[11, 9], [10, 12], [10, 10]], servingTeam: "A", serverNumber: 1, streaming: true, scorer: "Mint" },
  { ...base, id: "md-r16-5", divisionId: "md35", round: "R16", roundLabel: "Round of 16", courtId: "c6", startsAt: at("08:20"), status: "final", teamA: "okafor-lim", teamB: "dubois-sato", games: [[11, 8], [7, 11], [11, 9]] },
  { ...base, id: "md-r16-6", divisionId: "md35", round: "R16", roundLabel: "Round of 16", courtId: "c3", startsAt: at("08:20"), status: "final", teamA: "haddad-ng", teamB: "lee2-ortiz", games: [[11, 9], [13, 11]] },
  // Women's Doubles 3.0 — Round of 16
  { ...base, id: "wd-r16-1", divisionId: "wd30", round: "R16", roundLabel: "Round of 16", courtId: "c3", startsAt: at("10:40"), status: "warmup", teamA: "wichai-ito", teamB: "garcia-moore", games: [[0, 0]], scorer: "Joy" },
  { ...base, id: "wd-r16-2", divisionId: "wd30", round: "R16", roundLabel: "Round of 16", courtId: "c4", startsAt: at("10:40"), status: "called", teamA: "chen-kim", teamB: "novak-silva", games: [[0, 0]] },
  // Quarterfinals
  { ...base, id: "md-qf-1", divisionId: "md35", round: "QF", roundLabel: "Quarterfinals", courtId: "c1", startsAt: at("12:00"), status: "scheduled", teamA: "tanaka-reyes", teamB: "Winner CT 1", games: [] },
  { ...base, id: "md-qf-2", divisionId: "md35", round: "QF", roundLabel: "Quarterfinals", courtId: "c2", startsAt: at("12:00"), status: "scheduled", teamA: "Winner CT 2", teamB: "Winner CT 5", games: [] },
  { ...base, id: "md-qf-3", divisionId: "md35", round: "QF", roundLabel: "Quarterfinals", courtId: "c6", startsAt: at("12:30"), status: "scheduled", teamA: "okafor-lim", teamB: "haddad-ng", games: [] },
  { ...base, id: "md-sf-1", divisionId: "md35", round: "SF", roundLabel: "Semifinals", startsAt: "2026-12-21T10:00:00+07:00", status: "scheduled", teamA: "Winner QF1", teamB: "Winner QF2", games: [] },
  { ...base, id: "md-sf-2", divisionId: "md35", round: "SF", roundLabel: "Semifinals", startsAt: "2026-12-21T10:00:00+07:00", status: "scheduled", teamA: "Winner QF3", teamB: "Winner QF4", games: [] },
  { ...base, id: "md-f", divisionId: "md35", round: "F", roundLabel: "Final", startsAt: "2026-12-21T14:00:00+07:00", status: "scheduled", teamA: "Winner SF1", teamB: "Winner SF2", games: [] },
];

export const sessions: ClubSession[] = [
  { id: "s1", title: "Ladder night · 3.0–3.5", when: "Wed 18:00", kind: "ladder" },
  { id: "s2", title: "Open play · all levels", when: "Sat 08:00", kind: "open" },
  { id: "s3", title: "Beginners clinic with Coach Nok", when: "Sat 14:00", kind: "clinic" },
];

export const ladderPools: Pool[] = [
  { name: "Pool A", rows: [
    { playerId: "lee", wins: 4, diff: 19, move: "same" },
    { playerId: "tanaka", wins: 3, diff: 11, move: "same" },
    { playerId: "somchai", wins: 2, diff: -4, move: "same" },
    { playerId: "kowalski", wins: 1, diff: -9, move: "down" },
    { playerId: "patel", wins: 0, diff: -17, move: "down" },
  ] },
  { name: "Pool B", rows: [
    { playerId: "nakamura", wins: 4, diff: 22, move: "up" },
    { playerId: "jensen", wins: 3, diff: 8, move: "up" },
    { playerId: "brown", wins: 2, diff: 1, move: "same" },
    { playerId: "chaiyo", wins: 1, diff: -12, move: "same" },
    { playerId: "ito", wins: 0, diff: -19, move: "down" },
  ] },
  { name: "Pool C", rows: [
    { playerId: "wichai", wins: 4, diff: 16, move: "up" },
    { playerId: "garcia", wins: 3, diff: 9, move: "up" },
    { playerId: "moore", wins: 2, diff: -2, move: "same" },
    { playerId: "suzuki", wins: 1, diff: -8, move: "same" },
    { playerId: "ng", wins: 0, diff: -15, move: "down" },
  ] },
  { name: "Pool D", rows: [
    { playerId: "chen", wins: 3, diff: 12, move: "up" },
    { playerId: "novak", wins: 3, diff: 10, move: "up" },
    { playerId: "silva", wins: 2, diff: 3, move: "same" },
    { playerId: "dubois", wins: 1, diff: -9, move: "same" },
    { playerId: "sato", wins: 1, diff: -16, move: "same" },
  ] },
];

/** The signed-in player's competition identity (demo: Daniel Lee). */
export const ME_PLAYER_ID = "lee";
