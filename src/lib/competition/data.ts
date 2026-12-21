// Read layer for the Competition platform.
// Reads the current dataset: the club's live Director Desk data when the
// Supabase tables exist (see load.ts, called at the top of each server page),
// otherwise the 88 Winter Open sample data.
//
// One club per deployment for now, so the dataset is held per server
// instance; a white-label build with many clubs will pass it per request.
import * as S from "./sampleData";
import type { Dataset } from "./publicState";
import type { Court, Match, Player, Team } from "./types";

export const sampleDataset: Dataset = {
  club: S.club,
  event: S.event,
  courts: S.courts,
  players: S.players,
  teams: S.teams,
  matches: S.matches,
  sessions: S.sessions,
  ladderPools: S.ladderPools,
  mePlayerId: S.ME_PLAYER_ID,
  live: false,
};

let D: Dataset = sampleDataset;
export const setDataset = (d: Dataset) => {
  D = d;
};
export const isLiveData = () => D.live;

export const getClub = () => D.club;
export const getEvent = () => D.event;
export const getCourts = () => D.courts;
export const getSessions = () => D.sessions;
export const getLadderPools = () => D.ladderPools;
export const getMatches = () => D.matches;
export const getPlayers = () => D.players;

export const getPlayer = (id: string): Player | undefined => D.players.find((p) => p.id === id);
/** The signed-in player's competition profile, if they have one. */
export const getMe = (): Player | undefined => (D.mePlayerId ? getPlayer(D.mePlayerId) : undefined);
export const getTeam = (id: string): Team | undefined => D.teams.find((t) => t.id === id);
export const getCourt = (id: string): Court | undefined => D.courts.find((c) => c.id === id);
export const getCourtByNumber = (n: number) => D.courts.find((c) => c.number === n);

/** Team label, or the placeholder text ("Winner CT 1") for undecided slots. */
export const teamLabel = (idOrLabel: string) => getTeam(idOrLabel)?.label ?? idOrLabel;
export const teamPlayers = (idOrLabel: string) =>
  (getTeam(idOrLabel)?.playerIds ?? []).map((id) => getPlayer(id)!).filter(Boolean);

export const isLive = (m: Match) => m.status === "live";
export const currentGame = (m: Match): [number, number] => m.games[m.games.length - 1] ?? [0, 0];

/** The match on (or next up on) a court. */
export function matchOnCourt(courtId: string): { now?: Match; next?: Match } {
  const onCourt = D.matches
    .filter((m) => m.courtId === courtId && m.status !== "final")
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const now = onCourt.find((m) => m.status === "live" || m.status === "warmup");
  const next = onCourt.find((m) => m !== now);
  return { now, next };
}

export const liveMatches = () => D.matches.filter(isLive);
export const finishedMatches = () => D.matches.filter((m) => m.status === "final");

export function matchesForPlayer(playerId: string) {
  return D.matches.filter((m) => [m.teamA, m.teamB].some((t) => getTeam(t)?.playerIds.includes(playerId)));
}

/** Matches a placeholder like "Winner CT 1" to the live match on that court, so
 *  "your next match" can include a QF you are about to play into. */
export function nextMatchFor(playerId: string) {
  const mine = matchesForPlayer(playerId);
  const live = mine.find(isLive);
  const courtNums = mine.filter((m) => m.status !== "final").map((m) => getCourt(m.courtId ?? "")?.number);
  const followOn = D.matches.find(
    (m) => m.status === "scheduled" && [m.teamA, m.teamB].some((t) => courtNums.some((n) => n && t === `Winner CT ${n}`))
  );
  return { live, next: mine.find((m) => m.status === "scheduled") ?? followOn };
}

export const divisionCode = (id: string) => D.event.divisions.find((d) => d.id === id)?.code ?? id;
export const divisionName = (id: string) => D.event.divisions.find((d) => d.id === id)?.name ?? id;

export const timeOf = (iso: string) => iso.slice(11, 16);
export const dayOf = (iso: string) => iso.slice(0, 10);

export function winner(m: Match): "A" | "B" | undefined {
  if (m.status !== "final") return undefined;
  const a = m.games.filter(([x, y]) => x > y).length;
  const b = m.games.length - a;
  return a > b ? "A" : "B";
}
