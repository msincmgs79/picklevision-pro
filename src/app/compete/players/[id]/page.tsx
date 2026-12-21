import { notFound } from "next/navigation";
import PlayerProfile from "../../../../components/competition/PlayerProfile";
import { SampleDataNote } from "../../../../components/competition/ui";
import { getMe, getPlayer } from "../../../../lib/competition/data";
import { loadCompetition } from "../../../../lib/competition/load";

export default async function PlayerPage({ params }: { params: { id: string } }) {
  await loadCompetition();
  const p = getPlayer(params.id);
  if (!p) notFound();
  return (
    <>
      <PlayerProfile p={p} isMe={p.id === getMe()?.id} />
      <SampleDataNote />
    </>
  );
}
