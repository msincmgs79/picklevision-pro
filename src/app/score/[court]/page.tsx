import { notFound } from "next/navigation";
import Scorer from "./Scorer";
import { divisionCode, getCourtByNumber, matchOnCourt, teamLabel } from "../../../lib/competition/data";
import { FORMATS } from "../../../lib/competition/scoring";
import { loadCompetition } from "../../../lib/competition/load";

export const metadata = { title: "Referee scoring" };
export const dynamic = "force-dynamic";

export default async function ScorePage({ params, searchParams }: { params: { court: string }; searchParams: { code?: string } }) {
  const data = await loadCompetition();
  const court = getCourtByNumber(Number(params.court));
  if (!court) notFound();
  const { now, next } = matchOnCourt(court.id);
  const m = now ?? next;
  if (!m) notFound();
  return (
    <Scorer
      matchId={m.id}
      courtName={court.name}
      meta={`${divisionCode(m.divisionId)} · ${m.round} · ${FORMATS[m.format].label}`}
      format={m.format}
      names={{ A: teamLabel(m.teamA), B: teamLabel(m.teamB) }}
      clubId={data.live ? data.clubId : undefined}
      code={searchParams.code}
    />
  );
}
