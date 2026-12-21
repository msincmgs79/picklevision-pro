import LiveRefresh from "../../components/competition/LiveRefresh";
import { loadCompetition } from "../../lib/competition/load";

export const dynamic = "force-dynamic";

// Venue TVs: live club data, refreshed whenever the Director Desk or a
// referee changes something.
export default async function TvLayout({ children }: { children: React.ReactNode }) {
  const data = await loadCompetition();
  return (
    <>
      {children}
      <LiveRefresh clubId={data.clubId} />
    </>
  );
}
