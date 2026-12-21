import { NextResponse } from "next/server";
import { createClient } from "../../../../lib/supabase/server";
import { supabaseAdmin, serviceRoleConfigured } from "../../../../lib/share";

// Director Desk staff management: invite by email, change role, remove.
// Only a club owner/admin (or a super admin) may call it; the check runs as
// the signed-in user through club_role_in() before the service role is used.
const STAFF_ROLES = ["admin", "td", "desk", "referee"] as const;
type Role = (typeof STAFF_ROLES)[number];

type Body = { action: "invite" | "role" | "remove"; clubId: string; email: string; name?: string; role?: Role };

async function findUserId(admin: ReturnType<typeof supabaseAdmin>, email: string) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const u = data.users.find((x) => x.email?.toLowerCase() === email.toLowerCase());
    if (u) return u.id;
    if (data.users.length < 1000) return undefined;
  }
  return undefined;
}

export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const email = (body.email ?? "").trim().toLowerCase();
  if (!body.clubId || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return NextResponse.json({ error: "A valid email is needed." }, { status: 400 });
  if (body.action !== "remove" && !STAFF_ROLES.includes(body.role as Role)) return NextResponse.json({ error: "Pick a role." }, { status: 400 });

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { data: allowed, error: permError } = await supabase.rpc("club_role_in", { c: body.clubId, roles: ["owner", "admin"] });
  if (permError || !allowed) return NextResponse.json({ error: "Only the club owner or an admin can manage staff." }, { status: 403 });
  if (!serviceRoleConfigured) return NextResponse.json({ error: "Server key (SUPABASE_SERVICE_ROLE_KEY) isn't set in the deployment." }, { status: 500 });

  const admin = supabaseAdmin();
  try {
    let userId = await findUserId(admin, email);
    if (body.action === "invite" && !userId) {
      const origin = new URL(req.url).origin;
      const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
        redirectTo: `${origin}/auth/callback?next=/admin`,
        data: body.name ? { full_name: body.name } : undefined,
      });
      if (error) throw error;
      userId = data.user?.id;
    }
    if (!userId) {
      if (body.action === "remove") return NextResponse.json({ ok: true });
      throw new Error("Couldn't find or create that account.");
    }

    // Owners are never changed here, so a club can't lose its owner by mistake.
    const del = await admin.from("club_members").delete().eq("club_id", body.clubId).eq("user_id", userId).in("role", STAFF_ROLES as unknown as string[]);
    if (del.error) throw del.error;
    if (body.action !== "remove") {
      const ins = await admin.from("club_members").insert({ club_id: body.clubId, user_id: userId, role: body.role });
      if (ins.error) throw ins.error;
      await admin
        .from("staff_invites")
        .upsert({ club_id: body.clubId, email, name: body.name ?? null, role: body.role, invited_by: user.id, accepted_at: null }, { onConflict: "club_id,email" });
    } else {
      await admin.from("staff_invites").delete().eq("club_id", body.clubId).eq("email", email);
    }
    return NextResponse.json({ ok: true, invited: body.action === "invite" });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Something went wrong." }, { status: 500 });
  }
}
