// Director Desk — admin-side types.
// These mirror supabase/competition.sql plus supabase/competition_admin.sql
// (staff invites, registrations, referee codes, audit log). Until those tables
// are applied, the Desk keeps this state in the browser (see store.tsx).
import type { Court, Match, ScoringFormat } from "../types";

export type StaffRole = "owner" | "admin" | "td" | "desk" | "referee";

export type DrawType = "single_elim" | "double_elim" | "round_robin" | "pools_to_bracket";

export type EventStatus = "draft" | "published" | "live" | "finished";

export type DeskDivision = {
  id: string;
  code: string; // "MD 3.5"
  name: string; // "Men's Doubles 3.5"
  format: ScoringFormat;
  bestOf: 1 | 3;
  drawType: DrawType;
  cap: number; // max teams
  doubles: boolean;
  maxRating?: number;
};

export type DeskEvent = {
  id: string;
  name: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;
  status: EventStatus;
  courtIds: string[];
  fee: number; // THB per player
  divisions: DeskDivision[];
  /** Division ids whose draw is published (public + TVs can see it). */
  drawsPublished: string[];
  schedulePublished: boolean;
  firstStart: string; // "08:30"
  slotMinutes: number;
  restMinutes: number;
  /** Players enter themselves with this code (6 chars, shown as ABC-DEF). */
  entryCode?: string;
  entryCodeOn?: boolean;
  /** Players pay the entry fee online (Stripe) when they enter with the code. */
  payOnline?: boolean;
};

export type DeskPlayer = {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  gender?: "M" | "F";
  dupr?: number;
  duprId?: string;
  /** Linked PickleVision account, if the player has claimed their profile. */
  pvUserId?: string;
  invited?: boolean;
  /** Personal code that links a PickleVision account to this player. */
  claimCode?: string;
};

/** One team (or singles player) entered in one division. */
export type Entry = {
  id: string;
  eventId: string;
  divisionId: string;
  playerIds: string[]; // 1 for singles, 2 for doubles (1 = still needs a partner)
  paid: boolean;
  checkedIn: boolean;
  /** Paid online through Stripe (amount in THB). */
  paidOnline?: number;
  seed?: number;
};

export type DeskMatch = Match & {
  /** 6-digit code the referee types, or scans as a QR. Expires at full time. */
  refCode?: string;
  disputed?: boolean;
  forfeit?: "A" | "B";
  /** Bracket wiring: the winner of this match goes to `toMatch`, slot A or B. */
  toMatch?: string;
  toSlot?: "A" | "B";
  pool?: string;
};

export type Staff = {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  status: "active" | "invited";
};

export type ScreenKind = "show" | "courts" | "results" | "court";

export type Screen = {
  id: string;
  name: string;
  pairCode: string;
  shows: ScreenKind;
  court?: number;
  online: boolean;
};

export type AuditEntry = {
  id: string;
  at: string; // ISO
  who: string;
  what: string;
  detail?: string;
};

export type ClubSettings = {
  name: string;
  shortName: string;
  city: string;
  brandColor: string;
  poweredBy: boolean;
  defaultFormat: ScoringFormat;
  language: "en" | "th" | "both";
  youtubeChannel: string;
  streamKeySaved: boolean;
};

export type DeskState = {
  version: number;
  events: DeskEvent[];
  players: DeskPlayer[];
  entries: Entry[];
  matches: DeskMatch[];
  courts: Court[];
  staff: Staff[];
  screens: Screen[];
  audit: AuditEntry[];
  settings: ClubSettings;
  dismissed: string[];
  /** Entries players asked for with the event entry code, waiting for the director. */
  requests?: EntryRequest[];
};

export type EntryRequest = {
  id: string;
  eventId: string;
  divisionId: string;
  at: string; // ISO
  pvUserId: string;
  name: string;
  email?: string;
  dupr?: number;
  partnerName?: string;
  partnerEmail?: string;
  partnerDupr?: number;
  note?: string;
  /** Paid online through Stripe (amount in THB). */
  paidOnline?: number;
};
