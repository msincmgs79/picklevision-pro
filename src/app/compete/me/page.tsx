import PlayerProfile from "../../../components/competition/PlayerProfile";
import { SampleDataNote } from "../../../components/competition/ui";
import Link from "next/link";
import { getMe } from "../../../lib/competition/data";
import { loadCompetition } from "../../../lib/competition/load";
import PendingEntries from "../../../components/competition/PendingEntries";

// "My events": the signed-in member's competition profile. Until accounts are
// linked to club player records this shows the demo member.
export default async function MyEvents() {
  const data = await loadCompetition();
  const me = getMe();
  if (!me)
    return (
      <>
      <PendingEntries live={!!data.backend} />
      <div className="card" style={{ textAlign: "center", padding: 36 }}>
        <div className="section-title">Your matches show here</div>
        <p className="muted" style={{ marginTop: 6 }}>
          Sign in with the email you gave the club and your entries link automatically. Got a code from the club? Use it to enter an event or link your account.
        </p>
        <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap", marginTop: 14 }}>
          <Link href="/login?next=/compete/me" className="btn btn-primary">Sign in</Link>
          <Link href="/compete/join" className="btn">Enter with a code</Link>
        </div>
      </div>
      </>
    );
  return (
    <>
      <PendingEntries live={!!data.backend} />
      <PlayerProfile p={me} isMe />
      <SampleDataNote />
    </>
  );
}
