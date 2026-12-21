"use client";

import { useEffect, useState } from "react";
import { createClient } from "../../lib/supabase/client";
import { isSupabaseConfigured } from "../../lib/supabase/config";
import { liveMatches } from "../../lib/competition/data";

const SLUG = process.env.NEXT_PUBLIC_CLUB_SLUG || "88";

/** Courts live right now at the club, for the LIVE pill in the app menu. */
export function useLiveCount() {
  const [n, setN] = useState(() => (isSupabaseConfigured ? 0 : liveMatches().length));
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const sb = createClient();
    let alive = true;
    (async () => {
      const { data: club } = await sb.from("clubs").select("id").eq("slug", SLUG).maybeSingle();
      if (!club) return alive && setN(liveMatches().length);
      const { data } = await sb.from("public_state").select("state").eq("club_id", club.id).maybeSingle();
      const ms = (data?.state as { matches?: { status: string }[] } | null)?.matches;
      if (alive) setN(ms ? ms.filter((m) => m.status === "live").length : liveMatches().length);
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return n;
}
