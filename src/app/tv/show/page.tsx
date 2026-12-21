import Rotator from "../../../components/competition/tv/Rotator";
import CourtsBoard from "../../../components/competition/tv/CourtsBoard";
import DrawBoard from "../../../components/competition/tv/DrawBoard";
import ScheduleBoard from "../../../components/competition/tv/ScheduleBoard";
import ResultsBoard from "../../../components/competition/tv/ResultsBoard";
import { getEvent, getMatches } from "../../../lib/competition/data";
import { loadCompetition } from "../../../lib/competition/load";

export const metadata = { title: "Venue TV" };
export const dynamic = "force-dynamic";

const ALL = ["live", "draws", "schedule", "ladder"] as const;
type Screen = (typeof ALL)[number];

// Rotating TV mode: /tv/show?start=draws&d=md35&every=15&screens=live,draws
// Only display screens rotate — never referee, organiser or account pages.
export default async function TvShow({
  searchParams,
}: {
  searchParams: { start?: string; d?: string; every?: string; screens?: string; from?: string };
}) {
  const wanted = (searchParams.screens?.split(",").filter((s): s is Screen => (ALL as readonly string[]).includes(s)) ?? []) as Screen[];
  const screens: Screen[] = wanted.length ? wanted : [...ALL];
  const seconds = Math.min(Math.max(Number(searchParams.every) || 15, 5), 120);
  const exitHref = searchParams.from?.startsWith("/compete") ? searchParams.from : "/compete";

  await loadCompetition();
  const event = getEvent();
  const divisions = event.divisions.filter((d) => getMatches().some((m) => m.divisionId === d.id));

  const slides: { key: string; label: string; node: React.ReactNode }[] = [];
  for (const s of screens) {
    if (s === "live") slides.push({ key: "live", label: "Live courts", node: <CourtsBoard /> });
    if (s === "draws")
      for (const d of divisions) slides.push({ key: `draws:${d.id}`, label: `Draw · ${d.code}`, node: <DrawBoard divisionId={d.id} /> });
    if (s === "schedule") slides.push({ key: "schedule", label: "Order of play", node: <ScheduleBoard /> });
    if (s === "ladder") slides.push({ key: "ladder", label: "Ladder results", node: <ResultsBoard /> });
  }

  const startKey = searchParams.start === "draws" && searchParams.d ? `draws:${searchParams.d}` : searchParams.start;
  const start = Math.max(0, slides.findIndex((s) => s.key === startKey || s.key.startsWith(`${startKey}:`)));

  return (
    <Rotator labels={slides.map((s) => s.label)} seconds={seconds} start={start} exitHref={exitHref}>
      {slides.map((s) => (
        <div key={s.key}>{s.node}</div>
      ))}
    </Rotator>
  );
}
