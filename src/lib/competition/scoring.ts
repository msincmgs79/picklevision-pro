// Pickleball scoring rules engine.
//
// A match is an append-only log of events; the score is always *derived* by
// replaying the log. That makes undo trivial (drop the last event), makes
// offline sync safe (events carry a sequence number) and lets PickleVision
// line rallies up with video later by timestamp. The same function runs on the
// referee phone, the server and the TV/overlay pages, so they never disagree.

import type { ScoringFormat } from "./types";

export type Side = "A" | "B";

export type MatchEvent =
  | { seq: number; at: number; type: "rally"; winner: Side }
  | { seq: number; at: number; type: "timeout"; team: Side };

export type FormatRules = { pointsTo: number; winBy: number; bestOf: number; sideOut: boolean };

export const FORMATS: Record<ScoringFormat, FormatRules & { label: string }> = {
  sideout11: { label: "Side-out, to 11, win by 2", pointsTo: 11, winBy: 2, bestOf: 3, sideOut: true },
  rally15: { label: "Rally, to 15, win by 2", pointsTo: 15, winBy: 2, bestOf: 3, sideOut: false },
  rally21: { label: "Rally, to 21, win by 2", pointsTo: 21, winBy: 2, bestOf: 1, sideOut: false },
};

export type MatchState = {
  format: ScoringFormat;
  game: number; // 1-based
  score: Record<Side, number>;
  serving: Side;
  server: 1 | 2;
  gamesWon: Record<Side, number>;
  finishedGames: [number, number][];
  timeouts: Record<Side, number>; // used in the current game
  firstServer: Side; // who served first in game 1
  gameOver: boolean;
  matchOver: boolean;
  winner?: Side;
  lastRally?: { winner: Side; sideOut: boolean; point: boolean };
};

const other = (s: Side): Side => (s === "A" ? "B" : "A");

export function initialState(format: ScoringFormat, firstServer: Side = "A"): MatchState {
  const rules = FORMATS[format];
  return {
    format,
    game: 1,
    score: { A: 0, B: 0 },
    serving: firstServer,
    // Side-out doubles: the first serving team starts on server 2 ("0-0-2").
    server: rules.sideOut ? 2 : 1,
    gamesWon: { A: 0, B: 0 },
    finishedGames: [],
    timeouts: { A: 0, B: 0 },
    firstServer,
    gameOver: false,
    matchOver: false,
  };
}

function gameWinner(score: Record<Side, number>, r: FormatRules): Side | undefined {
  for (const s of ["A", "B"] as Side[]) {
    if (score[s] >= r.pointsTo && score[s] - score[other(s)] >= r.winBy) return s;
  }
  return undefined;
}

export function applyEvent(state: MatchState, ev: MatchEvent): MatchState {
  if (state.matchOver) return state;
  const r = FORMATS[state.format];
  const s: MatchState = {
    ...state,
    score: { ...state.score },
    gamesWon: { ...state.gamesWon },
    timeouts: { ...state.timeouts },
    finishedGames: [...state.finishedGames],
  };

  if (ev.type === "timeout") {
    s.timeouts[ev.team] += 1;
    return s;
  }

  // A rally after a finished game starts the next game.
  if (s.gameOver) startNextGame(s, r);

  let point = false;
  let sideOut = false;
  if (!r.sideOut) {
    // Rally scoring: every rally is a point; the winner serves next.
    s.score[ev.winner] += 1;
    point = true;
    s.serving = ev.winner;
  } else if (ev.winner === s.serving) {
    s.score[ev.winner] += 1;
    point = true;
  } else if (s.server === 1) {
    s.server = 2;
  } else {
    s.serving = other(s.serving);
    s.server = 1;
    sideOut = true;
  }
  s.lastRally = { winner: ev.winner, point, sideOut };

  const gw = gameWinner(s.score, r);
  if (gw) {
    s.gameOver = true;
    s.gamesWon[gw] += 1;
    s.finishedGames.push([s.score.A, s.score.B]);
    if (s.gamesWon[gw] > r.bestOf / 2) {
      s.matchOver = true;
      s.winner = gw;
    }
  }
  return s;
}

function startNextGame(s: MatchState, r: FormatRules) {
  // Serve alternates each game: game 1 the first server, game 2 the other team...
  s.game += 1;
  s.score = { A: 0, B: 0 };
  s.timeouts = { A: 0, B: 0 };
  s.gameOver = false;
  s.serving = s.game % 2 === 1 ? s.firstServer : other(s.firstServer);
  s.server = r.sideOut ? 2 : 1;
  s.lastRally = undefined;
}

export function replay(format: ScoringFormat, events: MatchEvent[], firstServer: Side = "A"): MatchState {
  return events.reduce(applyEvent, initialState(format, firstServer));
}

/** What the referee calls out loud: "9 – 7 – 2" (side-out) or "9 – 7" (rally). */
export function scoreCall(s: MatchState): string {
  const srv = s.score[s.serving];
  const rcv = s.score[other(s.serving)];
  return FORMATS[s.format].sideOut ? `${srv} – ${rcv} – ${s.server}` : `${srv} – ${rcv}`;
}

export function bannerText(s: MatchState, names: Record<Side, string>): string {
  if (s.matchOver && s.winner) return `Match to ${names[s.winner]}`;
  if (s.gameOver) return `Game ${s.game} to ${names[s.score.A > s.score.B ? "A" : "B"]} · next rally starts game ${s.game + 1}`;
  if (!s.lastRally) return `${names[s.serving]} to serve`;
  if (s.lastRally.sideOut) return `Side out · ${names[s.serving]} serve`;
  if (!s.lastRally.point) return `Second server`;
  return `Point ${names[s.lastRally.winner]}`;
}
