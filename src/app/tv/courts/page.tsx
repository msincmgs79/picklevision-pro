import { loadCompetition } from "../../../lib/competition/load";
import CourtsBoard from "../../../components/competition/tv/CourtsBoard";

export const metadata = { title: "Venue TV – live courts" };

// Single-board kiosk page. For a rotating TV use /tv/show.
export default async function TvCourts() {
  await loadCompetition();
  return <CourtsBoard />;
}
