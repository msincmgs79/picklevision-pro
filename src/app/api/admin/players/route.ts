import { NextResponse } from "next/server";
import { createClient } from "../../../../lib/supabase/server";
import { supabaseAdmin, serviceRoleConfigured } from "../../../../lib/share";

// Invites players to PickleVision from the Director Desk. Players who don't
// have an account get an invite email; when they sign in with that email
// their club entry links to their account automatically
// (claim_player_profiles). Players who already have an account need nothing:
// they are linked the next time they sign in.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { clubId?: string; emails?: string[] } | null;
  const emails = Array.from(new Set((body?.emails ?? []).map((e) => e.trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))).slice(0, 300);
  if (!body?.clubId || !emails.length) return NextResponse.json({ error: "No player emails to invite." }, { status: 400 });

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { data: allowed } = await supabase.rpc("club_role_in", { c: body.clubId, roles: ["owner", "admin", "td"] });
  if (!allowed) return NextResponse.json({ error: "Only tournament directors can invite players." }, { status: 403 });
  if (!serviceRoleConfigured) return NextResponse.json({ error: "Server key (SUPABASE_SERVICE_ROLE_KEY) isn't set in the deployment." }, { status: 500 });

  const admin = supabaseAdmin();
  const existing = new Set<string>();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    data.users.forEach((u) => u.email && existing.add(u.email.toLowerCase()));
    if (data.users.length < 1000) break;
  }
  const origin = new URL(req.url).origin;
  let invited = 0;
  const failed: string[] = [];
  for (const email of emails) {
    if (existing.has(email)) continue;
    const { error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: `${origin}/auth/callback?next=/compete/me` });
    if (error) failed.push(email);
    else invited++;
  }
  return NextResponse.json({ ok: true, invited, alreadyMembers: emails.filter((e) => existing.has(e)).length, failed });
}
