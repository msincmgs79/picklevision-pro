"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { createClient } from "../../lib/supabase/client";
import { isSupabaseConfigured } from "../../lib/supabase/config";

// Links a signed-in player to the club's player record that has the same
// email (claim_player_profiles in supabase/desk_live.sql), once per session.
// After that their entries and results show under "My events".
export default function ClaimProfile({ live }: { live: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!live || !isSupabaseConfigured) return;
    const sb = createClient();
    sb.auth.getUser().then(async ({ data }) => {
      const u = data.user;
      if (!u) return;
      const key = `pv-claimed-${u.id}`;
      if (sessionStorage.getItem(key)) return;
      const { data: n, error } = await sb.rpc("claim_player_profiles");
      if (!error) sessionStorage.setItem(key, "1");
      if (!error && typeof n === "number" && n > 0) router.refresh();
    });
  }, [live, router]);
  return null;
}
