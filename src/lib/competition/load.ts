// Server-only: loads the club's live Competition data into data.ts.
// Call `await loadCompetition()` at the top of any server page or layout that
// reads data.ts. Falls back to the sample data when Supabase or the Director
// Desk tables (supabase/desk_live.sql) aren't set up yet.
import { cache } from "react";
import { createClient } from "../supabase/server";
import { isSupabaseConfigured } from "../supabase/config";
import { sampleDataset, setDataset } from "./data";
import { publicToDataset, type Dataset, type PublicState } from "./publicState";

export const CLUB_SLUG = process.env.NEXT_PUBLIC_CLUB_SLUG || "88";

// `backend` = the Director Desk tables exist, so entry codes, account links
// and referee codes work for real, even while the pages still show sample data.
export const loadCompetition = cache(async (): Promise<Dataset & { clubId?: string; backend?: boolean }> => {
  // Test switch: renders the public pages from the Desk's sample data through
  // the same conversion live data takes (COMPETITION_DATA=desk-sample).
  if (process.env.COMPETITION_DATA === "desk-sample") {
    const { seedState } = await import("./desk/seed");
    const { toPublic } = await import("./publicState");
    const d = publicToDataset(toPublic(seedState()), CLUB_SLUG, "desk-sample");
    setDataset(d);
    return d;
  }
  if (!isSupabaseConfigured) {
    setDataset(sampleDataset);
    return sampleDataset;
  }
  try {
    const supabase = createClient();
    const { data: club, error } = await supabase.from("clubs").select("id, slug").eq("slug", CLUB_SLUG).maybeSingle();
    if (error || !club) throw new Error("no club");
    const { data: row } = await supabase.from("public_state").select("state").eq("club_id", club.id).maybeSingle();
    // Keep the sample data on the public pages until the club publishes its
    // first real event (drafts and test events stay private).
    if (!row?.state || !((row.state as PublicState).events?.length > 0)) {
      setDataset(sampleDataset);
      return { ...sampleDataset, clubId: club.id, backend: true };
    }
    let userId: string | undefined;
    try {
      const { data } = await supabase.auth.getUser();
      userId = data.user?.id;
    } catch {
      /* signed out */
    }
    const d = publicToDataset(row.state as PublicState, club.slug, club.id, userId);
    setDataset(d);
    return { ...d, clubId: club.id, backend: true };
  } catch {
    setDataset(sampleDataset);
    return sampleDataset;
  }
});
