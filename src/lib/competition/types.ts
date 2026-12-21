// Competition platform — shared types.
// These mirror the tables in supabase/competition.sql so the sample data in
// sampleData.ts can be swapped for Supabase queries without touching pages.

export type ClubRole = "owner" | "admin" | "td" | "referee" | "coach" | "player";

export type Club = {
  id: string;
  slug: string; // subdomain, e.g. "88" -> 88.yourplatform.app
  name: string;
  shortName: string;
  city: string;
  brandColor: string;
  courtCount: number;
  poweredBy: boolean;
};

export type Player = {
  id: string;
  name: string;
  short: string; // name as shown on boards, e.g. "Somchai R."
  initials: string;
  hand: "Right" | "Left";
  dupr: number;
  ladder?: string;
  ladderRank?: number;
  winLoss: [number, number];
  form: ("W" | "L")[];
  /** Linked PickleVision account, when the player has one. */
  pvUserId?: string;
};

export type Team = { id: string; playerIds: string[]; label: string };

export type ScoringFormat = "sideout11" | "rally15" | "rally21";

export type MatchStatus = "scheduled" | "called" | "warmup" | "live" | "final";

export type Match = {
  id: string;
  eventId: string;
  divisionId: string;
  round: string; // "R16", "QF"...
  roundLabel: string; // "Round of 16"
  courtId?: string;
  startsAt: string; // ISO
  status: MatchStatus;
  teamA: string; // team id or placeholder label
  teamB: string;
  games: [number, number][]; // finished + current game
  servingTeam?: "A" | "B";
  serverNumber?: 1 | 2;
  format: ScoringFormat;
  streaming?: boolean;
  scorer?: string;
};

export type Court = {
  id: string;
  number: number;
  name: string;
  hasCamera: boolean;
  scorer?: string;
  scorerOnline?: boolean;
  nextLabel?: string;
  /** YouTube live link for this court's camera (shown on the public court page). */
  youtube?: string;
};

export type Division = { id: string; code: string; name: string };

export type CompEvent = {
  id: string;
  name: string;
  dayLabel: string;
  startDate: string;
  divisions: Division[];
  playerCount: number;
};

export type ClubSession = { id: string; title: string; when: string; kind: "ladder" | "open" | "clinic" };

export type PoolRow = { playerId: string; wins: number; diff: number; move: "up" | "down" | "same" };
export type Pool = { name: string; rows: PoolRow[] };
