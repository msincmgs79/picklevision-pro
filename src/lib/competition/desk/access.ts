// Who may open the Director Desk. Server-only.
//
// - Supabase not configured (local dev): demo access.
// - Signed out: no access (sent to /admin/login).
// - club_members table not created yet: any signed-in user gets the Desk in
//   demo mode. It only holds sample data in their own browser, so nothing real
//   can be changed. This lets the owner try the Desk before the database step.
// - club_members exists: only owner / admin / td / desk roles get in. A
//   referee-only account is sent to the referee screen instead.
import { createClient } from "../../supabase/server";
import { isSupabaseConfigured } from "../../supabase/config";
import type { StaffRole } from "./types";

export type DeskAccess =
  | { ok: true; demo: boolean; email: string | null; name: string; role: StaffRole }
  | { ok: false; reason: "signed_out" | "not_staff" | "referee_only" };

const DESK_ROLES: StaffRole[] = ["owner", "admin", "td", "desk"];
const RANK: StaffRole[] = ["owner", "admin", "td", "desk", "referee"];

export const ROLE_LABEL: Record<StaffRole, string> = {
  owner: "Owner",
  admin: "Admin",
  td: "Tournament director",
  desk: "Desk",
  referee: "Referee",
};

export async function getDeskAccess(): Promise<DeskAccess> {
  if (!isSupabaseConfigured) return { ok: true, demo: true, email: null, name: "Demo director", role: "owner" };

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: "signed_out" };

  const name = (user.user_metadata?.full_name as string | undefined) || user.email?.split("@")[0] || "Director";
  const { data, error } = await supabase.from("club_members").select("role").eq("user_id", user.id);

  if (error) {
    // Table not created yet (Postgres 42P01 / PostgREST PGRST205): demo mode.
    const missing = error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message);
    if (missing) return { ok: true, demo: true, email: user.email ?? null, name, role: "owner" };
    return { ok: false, reason: "not_staff" };
  }

  const roles = (data ?? []).map((r) => r.role as StaffRole);
  const best = RANK.find((r) => roles.includes(r));
  if (best && DESK_ROLES.includes(best)) return { ok: true, demo: false, email: user.email ?? null, name, role: best };
  if (best === "referee") return { ok: false, reason: "referee_only" };
  return { ok: false, reason: "not_staff" };
}
