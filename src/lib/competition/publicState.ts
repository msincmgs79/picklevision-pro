// The public copy of a club's Director Desk data, and its conversion into the
// shapes the Competition pages, TVs and overlay already use.
//
// The Desk writes `toPublic(state)` next to its own document on every save
// (supabase/desk_live.sql). It holds only what fans may see: published events
// and draws, player names and ratings, courts and scores. No emails, phones,
// fees, payment status, referee codes or staff.
import type { DeskEvent, DeskMatch, DeskState } from "./desk/types";
import type { Club, ClubSession, CompEvent, Court, Match, Player, Pool, Team } from "./types";

export type PublicState = {
  settings: Pick<DeskState["settings"], "name" | "shortName" | "city" | "brandColor" | "poweredBy">;
  courts: Court[];
  events: (Pick<DeskEvent, "id" | "name" | "startDate" | "endDate" | "status" | "schedulePublished"> & {
    divisions: { id: string; code: string; name: string }[];
  })[];
  players: { id: string; name: string; dupr?: number; pvUserId?: string }[];
  entries: { id: string; eventId: string; divisionId: string; playerIds: string[]; seed?: number }[];
  matches: Omit<DeskMatch, "refCode">[];
};

export function toPublic(s: DeskState): PublicState {
  const events = s.events.filter((e) => e.status !== "draft" && e.drawsPublished.length > 0);
  const published = new Set(events.flatMap((e) => e.drawsPublished.map((d) => `${e.id}|${d}`)));
  const matches = s.matches.filter((m) => published.has(`${m.eventId}|${m.divisionId}`));
  const entryIds = new Set(matches.flatMap((m) => [m.teamA, m.teamB]));
  const entries = s.entries.filter((e) => entryIds.has(e.id));
  const playerIds = new Set(entries.flatMap((e) => e.playerIds));
  return {
    settings: { name: s.settings.name, shortName: s.settings.shortName, city: s.settings.city, brandColor: s.settings.brandColor, poweredBy: s.settings.poweredBy },
    courts: s.courts.map((c) => ({ id: c.id, number: c.number, name: c.name, hasCamera: c.hasCamera, scorer: c.scorer, scorerOnline: c.scorerOnline, nextLabel: c.nextLabel, youtube: c.youtube })),
    events: events.map((e) => ({
      id: e.id,
      name: e.name,
      startDate: e.startDate,
      endDate: e.endDate,
      status: e.status,
      schedulePublished: e.schedulePublished,
      divisions: e.divisions.filter((d) => e.drawsPublished.includes(d.id)).map((d) => ({ id: d.id, code: d.code, name: d.name })),
    })),
    players: s.players.filter((p) => playerIds.has(p.id)).map((p) => ({ id: p.id, name: p.name, dupr: p.dupr, pvUserId: p.pvUserId })),
    entries: entries.map((e) => ({ id: e.id, eventId: e.eventId, divisionId: e.divisionId, playerIds: e.playerIds, seed: e.seed })),
    matches: matches.map(({ refCode, ...m }) => m), // eslint-disable-line @typescript-eslint/no-unused-vars
  };
}

/** Everything the public Competition pages read (see data.ts). */
export type Dataset = {
  club: Club;
  event: CompEvent;
  courts: Court[];
  players: Player[];
  teams: Team[];
  matches: Match[];
  sessions: ClubSession[];
  ladderPools: Pool[];
  mePlayerId?: string;
  live: boolean;
};

const surname = (name: string) => name.trim().split(/\s+/).slice(-1)[0] ?? name;
const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((x) => x[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();

/** Picks the event to feature: running now, else next published, else latest finished. */
function featured(ps: PublicState) {
  const today = new Date().toISOString().slice(0, 10);
  return (
    ps.events.find((e) => e.status === "live") ??
    [...ps.events].filter((e) => e.status === "published" && e.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate))[0] ??
    [...ps.events].sort((a, b) => b.startDate.localeCompare(a.startDate))[0]
  );
}

export function publicToDataset(ps: PublicState, slug: string, clubId: string, userId?: string): Dataset {
  const ev = featured(ps);
  const players: Player[] = ps.players.map((p) => {
    const mine = ps.matches.filter((m) => m.status === "final" && [m.teamA, m.teamB].some((t) => ps.entries.find((e) => e.id === t)?.playerIds.includes(p.id)));
    const won = mine.filter((m) => {
      const a = m.games.filter(([x, y]) => x > y).length;
      const b = m.games.filter(([x, y]) => y > x).length;
      const side = ps.entries.find((e) => e.id === m.teamA)?.playerIds.includes(p.id) ? "A" : "B";
      if (m.forfeit) return m.forfeit !== side;
      return side === "A" ? a > b : b > a;
    });
    return {
      id: p.id,
      name: p.name,
      short: `${p.name.split(" ")[0]} ${surname(p.name)[0] ?? ""}.`.trim(),
      initials: initials(p.name),
      hand: "Right",
      dupr: p.dupr ?? 0,
      winLoss: [won.length, mine.length - won.length],
      form: mine.slice(-8).map((m) => (won.includes(m) ? "W" : "L")),
      pvUserId: p.pvUserId,
    };
  });
  const teams: Team[] = ps.entries.map((e) => ({
    id: e.id,
    playerIds: e.playerIds,
    label: e.playerIds.map((pid) => surname(ps.players.find((p) => p.id === pid)?.name ?? "?")).join(" / "),
  }));
  const matches: Match[] = ps.matches
    .filter((m) => !ev || m.eventId === ev.id)
    .map((m) => ({
      ...m,
      startsAt: m.startsAt || `${ev?.startDate ?? "2099-01-01"}T23:59:00+07:00`,
      roundLabel: m.roundLabel,
      teamA: m.teamA,
      teamB: m.teamB,
    }));
  const club: Club = {
    id: clubId,
    slug,
    name: ps.settings.name,
    shortName: ps.settings.shortName,
    city: ps.settings.city,
    brandColor: ps.settings.brandColor,
    courtCount: ps.courts.length,
    poweredBy: ps.settings.poweredBy,
  };
  const event: CompEvent = ev
    ? {
        id: ev.id,
        name: ev.name,
        dayLabel: ev.status === "live" ? "Live now" : ev.status === "finished" ? "Results" : `Starts ${ev.startDate}`,
        startDate: ev.startDate,
        divisions: ev.divisions,
        playerCount: new Set(ps.entries.filter((e) => e.eventId === ev.id).flatMap((e) => e.playerIds)).size,
      }
    : { id: "none", name: "No event published yet", dayLabel: "", startDate: new Date().toISOString().slice(0, 10), divisions: [], playerCount: 0 };
  const me = userId ? players.find((p) => p.pvUserId === userId)?.id : undefined;
  return { club, event, courts: ps.courts, players, teams, matches, sessions: [], ladderPools: [], mePlayerId: me, live: true };
}
