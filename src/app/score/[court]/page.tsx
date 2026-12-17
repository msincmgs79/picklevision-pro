import { notFound } from "next/navigation";
import Scorer from "./Scorer";
import { divisionCode, getCourtByNumber, matchOnCourt, teamLabel } from "../../../lib/competition/data";
import { FORMATS } from "../../../lib/competition/scoring";

export const metadata = { title: "Referee scoring" };

export default function ScorePage({ params }: { params: { court: string } }) {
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
    />
  );
}
