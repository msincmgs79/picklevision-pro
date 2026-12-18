import PlayerProfile from "../../../components/competition/PlayerProfile";
import { SampleDataNote } from "../../../components/competition/ui";
import { getMe } from "../../../lib/competition/data";

// "My events": the signed-in member's competition profile. Until accounts are
// linked to club player records this shows the demo member.
export default function MyEvents() {
  return (
    <>
      <PlayerProfile p={getMe()} isMe />
      <SampleDataNote />
    </>
  );
}
