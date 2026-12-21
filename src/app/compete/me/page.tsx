import PlayerProfile from "../../../components/competition/PlayerProfile";
import { SampleDataNote } from "../../../components/competition/ui";
import Link from "next/link";
import { getMe } from "../../../lib/competition/data";
import { loadCompetition } from "../../../lib/competition/load";

// "My events": the signed-in member's competition profile. Until accounts are
// linked to club player records this shows the demo member.
export default async function MyEvents() {
  await loadCompetition();
  const me = getMe();
  if (!me)
    return (
      <div className="card" style={{ textAlign: "center", padding: 36 }}>
        <div className="section-title">Your matches show here</div>
        <p className="muted" style={{ marginTop: 6 }}>Sign in with the email you entered the event with. The club links your entry to your PickleVision account.</p>
        <Link href="/login" className="btn btn-primary" style={{ marginTop: 14 }}>Sign in</Link>
      </div>
    );
  return (
    <>
      <PlayerProfile p={me} isMe />
      <SampleDataNote />
    </>
  );
}
