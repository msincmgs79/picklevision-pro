// Read layer for the Competition platform.
// Today every function returns the sample data. When the Supabase tables in
// supabase/competition.sql are live, replace the bodies one at a time — the
// pages only depend on these signatures.
import * as S from "./sampleData";
import type { Court, Match, Player, Team } from "./types";

export const getClub = () => S.club;
export const getEvent = () => S.event;
export const getCourts = () => S.courts;
export const getSessions = () => S.sessions;
export const getLadderPools = () => S.ladderPools;
export const getMatches = () => S.matches;

export const getPlayer = (id: string): Player | undefined => S.players.find((p) => p.id === id);
export const getMe = () => getPlayer(S.ME_PLAYER_ID)!;
export const getTeam = (id: string): Team | undefined => S.teams.find((t) => t.id === id);
export const getCourt = (id: string): Court | undefined => S.courts.find((c) => c.id === id);
export const getCourtByNumber = (n: number) => S.courts.find((c) => c.number === n);

/** Team label, or the placeholder text ("Winner CT 1") for undecided slots. */
export const teamLabel = (idOrLabel: string) => getTeam(idOrLabel)?.label ?? idOrLabel;
export const teamPlayers = (idOrLabel: string) =>
  (getTeam(idOrLabel)?.playerIds ?? []).map((id) => getPlayer(id)!).filter(Boolean);

export const isLive = (m: Match) => m.status === "live";
export const currentGame = (m: Match): [number, number] => m.games[m.games.length - 1] ?? [0, 0];

/** The match on (or next up on) a court. */
export function matchOnCourt(courtId: string): { now?: Match; next?: Match } {
  const onCourt = S.matches
    .filter((m) => m.courtId === courtId && m.status !== "final")
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const now = onCourt.find((m) => m.status === "live" || m.status === "warmup");
  const next = onCourt.find((m) => m !== now);
  return { now, next };
}

export const liveMatches = () => S.matches.filter(isLive);
export const finishedMatches = () => S.matches.filter((m) => m.status === "final");

export function matchesForPlayer(playerId: string) {
  return S.matches.filter((m) => [m.teamA, m.teamB].some((t) => getTeam(t)?.playerIds.includes(playerId)));
}

/** Matches a placeholder like "Winner CT 1" to the live match on that court, so
 *  "your next match" can include a QF you are about to play into. */
export function nextMatchFor(playerId: string) {
  const mine = matchesForPlayer(playerId);
  const live = mine.find(isLive);
  const courtNums = mine.filter((m) => m.status !== "final").map((m) => getCourt(m.courtId ?? "")?.number);
  const followOn = S.matches.find(
    (m) => m.status === "scheduled" && [m.teamA, m.teamB].some((t) => courtNums.some((n) => n && t === `Winner CT ${n}`))
  );
  return { live, next: mine.find((m) => m.status === "scheduled") ?? followOn };
}

export const divisionCode = (id: string) => S.event.divisions.find((d) => d.id === id)?.code ?? id;
export const divisionName = (id: string) => S.event.divisions.find((d) => d.id === id)?.name ?? id;

export const timeOf = (iso: string) => iso.slice(11, 16);
export const dayOf = (iso: string) => iso.slice(0, 10);

export function winner(m: Match): "A" | "B" | undefined {
  if (m.status !== "final") return undefined;
  const a = m.games.filter(([x, y]) => x > y).length;
  const b = m.games.length - a;
  return a > b ? "A" : "B";
}
