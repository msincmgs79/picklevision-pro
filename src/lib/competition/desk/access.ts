// Who may open the Director Desk. Server-only.
//
// - Supabase not configured (local dev): demo access.
// - Signed out: no access (sent to /admin/login).
// - club_members table not created yet: any signed-in user gets the Desk in
//   demo mode. It only holds sample data in their own browser, so nothing real
//   can be changed. This lets the owner try the Desk before the database step.
// - club_members exists: only owner / admin / td / desk roles get in. A
//   referee-only account is sent to the referee screen instead.
// - Super admins (the platform owner) always get full access at every club,
//   whatever club_members says. Set SUPER_ADMIN_EMAILS (comma-separated,
//   server-only env var on Vercel) and/or add the user to platform_admins.
import { createClient } from "../../supabase/server";
import { isSupabaseConfigured } from "../../supabase/config";
import type { StaffRole } from "./types";

export type DeskAccess =
  | { ok: true; demo: boolean; email: string | null; name: string; role: StaffRole; superAdmin: boolean }
  | { ok: false; reason: "signed_out" | "not_staff" | "referee_only" };

const DESK_ROLES: StaffRole[] = ["owner", "admin", "td", "desk"];
const RANK: StaffRole[] = ["owner", "admin", "td", "desk", "referee"];

export const SUPER_ADMIN_LABEL = "Super admin";

export const ROLE_LABEL: Record<StaffRole, string> = {
  owner: "Owner",
  admin: "Admin",
  td: "Tournament director",
  desk: "Desk",
  referee: "Referee",
};

export async function getDeskAccess(): Promise<DeskAccess> {
  if (!isSupabaseConfigured) return { ok: true, demo: true, email: null, name: "Demo director", role: "owner", superAdmin: false };

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: "signed_out" };

  const name = (user.user_metadata?.full_name as string | undefined) || user.email?.split("@")[0] || "Director";
  const superAdmin = isSuperAdminEmail(user.email) || (await inPlatformAdmins(supabase, user.id));
  const { data, error } = await supabase.from("club_members").select("role").eq("user_id", user.id);

  // Super admin: always in, always owner-level, even with no club role or no tables yet.
  if (superAdmin) {
    const tablesMissing = !!error && isMissingTable(error);
    return { ok: true, demo: tablesMissing, email: user.email ?? null, name, role: "owner", superAdmin: true };
  }

  if (error) {
    // Table not created yet (Postgres 42P01 / PostgREST PGRST205): demo mode.
    if (isMissingTable(error)) return { ok: true, demo: true, email: user.email ?? null, name, role: "owner", superAdmin: false };
    return { ok: false, reason: "not_staff" };
  }

  const roles = (data ?? []).map((r) => r.role as StaffRole);
  const best = RANK.find((r) => roles.includes(r));
  if (best && DESK_ROLES.includes(best)) return { ok: true, demo: false, email: user.email ?? null, name, role: best, superAdmin: false };
  if (best === "referee") return { ok: false, reason: "referee_only" };
  return { ok: false, reason: "not_staff" };
}

function isMissingTable(error: { code?: string; message: string }) {
  return error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message);
}

/** SUPER_ADMIN_EMAILS is read on the server only, so it never reaches the browser. */
export function isSuperAdminEmail(email?: string | null) {
  if (!email) return false;
  const list = (process.env.SUPER_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.toLowerCase());
}

async function inPlatformAdmins(supabase: ReturnType<typeof createClient>, userId: string) {
  const { data, error } = await supabase.from("platform_admins").select("user_id").eq("user_id", userId).maybeSingle();
  return !error && !!data;
}

/** The club this deployment runs, if the Desk tables are set up; otherwise undefined (demo mode). */
export async function getDeskClubId(): Promise<string | undefined> {
  if (!isSupabaseConfigured) return undefined;
  const supabase = createClient();
  const { data: club } = await supabase.from("clubs").select("id").eq("slug", process.env.NEXT_PUBLIC_CLUB_SLUG || "88").maybeSingle();
  if (!club) return undefined;
  const { error } = await supabase.from("desk_state").select("club_id").eq("club_id", club.id).limit(1);
  if (error) return undefined;
  return club.id as string;
}
