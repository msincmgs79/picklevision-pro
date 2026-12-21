"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { createClient } from "../../lib/supabase/client";
import { isSupabaseConfigured } from "../../lib/supabase/config";

// Keeps a server-rendered Competition page, TV or overlay current: refreshes
// when the club's public data changes (Supabase Realtime), and every 20 s as a
// fallback in case the realtime connection drops.
export default function LiveRefresh({ clubId }: { clubId?: string }) {
  const router = useRouter();
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    const refresh = () => {
      const wait = Math.max(0, 1000 - (Date.now() - last.current));
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        last.current = Date.now();
        router.refresh();
      }, wait);
    };
    const poll = setInterval(refresh, 20000);
    let cleanup = () => {};
    if (isSupabaseConfigured && clubId) {
      const sb = createClient();
      const ch = sb
        .channel(`public_state:${clubId}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "public_state", filter: `club_id=eq.${clubId}` }, refresh)
        .subscribe();
      cleanup = () => {
        sb.removeChannel(ch);
      };
    }
    return () => {
      clearInterval(poll);
      if (timer.current) clearTimeout(timer.current);
      cleanup();
    };
  }, [clubId, router]);
  return null;
}
