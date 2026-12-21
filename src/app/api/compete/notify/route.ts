import { NextResponse } from "next/server";
import webpush from "web-push";
import { createClient } from "../../../../lib/supabase/server";
import { supabaseAdmin, serviceRoleConfigured } from "../../../../lib/share";
import type { DeskState } from "../../../../lib/competition/desk/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PUBLIC = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
const PRIVATE = process.env.VAPID_PRIVATE_KEY || "";
const SUBJECT = process.env.VAPID_SUBJECT || "mailto:support@picklevision.app";
if (PUBLIC && PRIVATE) {
  try {
    webpush.setVapidDetails(SUBJECT, PUBLIC, PRIVATE);
  } catch {}
}

type Body = { clubId?: string; kind?: "called" | "approved"; matchId?: string; courtId?: string; userIds?: string[]; eventId?: string };

// Phone alerts to players from the Director Desk: "You're on Court 3 now"
// when a match is called, and "You're in" when an entry is approved. Only
// club staff can send, and only to players linked to that club's entries.
export async function POST(req: Request) {
  if (!PUBLIC || !PRIVATE || !serviceRoleConfigured) return NextResponse.json({ ok: false, reason: "push not configured" });
  const body = (await req.json().catch(() => ({}))) as Body;
  if (!body.clubId) return NextResponse.json({ ok: false }, { status: 400 });

  const supabase = createClient();
  const { data: allowed } = await supabase.rpc("club_role_in", { c: body.clubId, roles: ["owner", "admin", "td", "desk"] });
  if (!allowed) return NextResponse.json({ ok: false }, { status: 403 });
  const { data: row } = await supabase.from("desk_state").select("state").eq("club_id", body.clubId).maybeSingle();
  const s = row?.state as DeskState | undefined;
  if (!s) return NextResponse.json({ ok: false }, { status: 404 });

  const playerUser = (pid: string) => s.players.find((p) => p.id === pid)?.pvUserId;
  const teamName = (entryId: string) =>
    (s.entries.find((e) => e.id === entryId)?.playerIds ?? [])
      .map((pid) => s.players.find((p) => p.id === pid)?.name.split(" ").slice(-1)[0])
      .filter(Boolean)
      .join(" / ") || "TBD";

  let users: string[] = [];
  let title = "";
  let text = "";
  let url = "/compete/me";

  if (body.kind === "called") {
    const m = s.matches.find((x) => x.id === body.matchId);
    const court = s.courts.find((c) => c.id === body.courtId);
    if (!m || !court) return NextResponse.json({ ok: false }, { status: 404 });
    users = [m.teamA, m.teamB].flatMap((t) => s.entries.find((e) => e.id === t)?.playerIds ?? []).map(playerUser).filter((x): x is string => !!x);
    const ev = s.events.find((e) => e.id === m.eventId);
    title = `You're on ${court.name} now`;
    text = `${teamName(m.teamA)} v ${teamName(m.teamB)} · ${ev?.divisions.find((d) => d.id === m.divisionId)?.code ?? ""} ${m.roundLabel ?? ""}`.trim();
    url = `/compete/live/${court.number}`;
  } else if (body.kind === "approved") {
    const ev = s.events.find((e) => e.id === body.eventId);
    // Only users this club actually knows: a pending request or a linked player.
    const known = new Set([...(s.requests ?? []).map((r) => r.pvUserId), ...s.players.map((p) => p.pvUserId).filter(Boolean)]);
    users = (body.userIds ?? []).filter((u) => known.has(u));
    title = "You're in";
    text = `Your entry for ${ev?.name ?? "the event"} is confirmed.`;
  }
  users = Array.from(new Set(users));
  if (!users.length) return NextResponse.json({ ok: true, sent: 0 });

  const admin = supabaseAdmin();
  const { data: subs } = await admin.from("push_subscriptions").select("endpoint, p256dh, auth").in("user_id", users);
  const payload = JSON.stringify({ title, body: text, url });
  await Promise.all(
    (subs ?? []).map((sub) =>
      webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload).catch(async (err: { statusCode?: number }) => {
        if (err?.statusCode === 404 || err?.statusCode === 410) await admin.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
      })
    )
  );
  return NextResponse.json({ ok: true, sent: subs?.length ?? 0 });
}
