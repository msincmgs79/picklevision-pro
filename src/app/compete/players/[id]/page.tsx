import { notFound } from "next/navigation";
import PlayerProfile from "../../../../components/competition/PlayerProfile";
import { SampleDataNote } from "../../../../components/competition/ui";
import { getMe, getPlayer } from "../../../../lib/competition/data";

export default function PlayerPage({ params }: { params: { id: string } }) {
  const p = getPlayer(params.id);
  if (!p) notFound();
  return (
    <>
      <PlayerProfile p={p} isMe={p.id === getMe().id} />
      <SampleDataNote />
    </>
  );
}
