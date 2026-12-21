import { PageIntro } from "../../../components/competition/ui";
import { loadCompetition } from "../../../lib/competition/load";
import { createClient } from "../../../lib/supabase/server";
import { isSupabaseConfigured } from "../../../lib/supabase/config";
import JoinForm from "./JoinForm";

export const dynamic = "force-dynamic";

// Players enter a competition themselves with the event's entry code, or link
// their account to the club's player record with their personal claim code.
// Nobody is entered just for having a PickleVision account.
export default async function Join({ searchParams }: { searchParams: { code?: string } }) {
  const data = await loadCompetition();
  let signedIn = false;
  let name = "";
  if (isSupabaseConfigured) {
    const {
      data: { user },
    } = await createClient().auth.getUser();
    signedIn = !!user;
    name = (user?.user_metadata?.full_name as string) || (user?.user_metadata?.name as string) || "";
  }
  return (
    <div style={{ maxWidth: 620 }}>
      <PageIntro eyebrow="Enter a competition" title="Enter with a code" sub="Got a code from the club? Type it here. An event code lets you enter yourself. A personal code links your PickleVision account to your club player record." />
      <JoinForm live={!!data.backend} signedIn={signedIn} defaultName={name} initialCode={searchParams.code ?? ""} />
    </div>
  );
}
