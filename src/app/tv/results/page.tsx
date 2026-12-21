import { loadCompetition } from "../../../lib/competition/load";
import ResultsBoard from "../../../components/competition/tv/ResultsBoard";

export const metadata = { title: "Venue TV – session results" };

export default async function TvResults() {
  await loadCompetition();
  return <ResultsBoard />;
}
