import { NextResponse } from "next/server";
import { createClient } from "../../../../../lib/supabase/server";
import { isSupabaseConfigured, VIDEO_BUCKET } from "../../../../../lib/supabase/config";
import { signedReadUrl, useR2 } from "../../../../../lib/storage/server";
import { visionKeys } from "../../../../../lib/vision";
import { parseVisionScore } from "../../../../../lib/visionScore";

// Tap-to-score for Match Vision: who won each point, saved as score.json next to
// the timeline. Anyone who can see the match can read it; only the owner saves.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function load(matchId: string) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: "Not signed in." }, { status: 401 }) };
  const { data: match } = await supabase.from("matches").select("id, video_path").eq("id", matchId).single();
  if (!match?.video_path) return { error: NextResponse.json({ error: "Match not found." }, { status: 404 }) };
  return { supabase, user, match, key: visionKeys(match.video_path, match.id).score };
}

export async function GET(_req: Request, { params }: { params: { matchId: string } }) {
  if (!isSupabaseConfigured) return NextResponse.json({ error: "Backend not configured." }, { status: 503 });
  const r = await load(params.matchId);
  if ("error" in r) return r.error;
  const url = await signedReadUrl(r.supabase, r.key, 120);
  const res = url ? await fetch(url, { cache: "no-store" }) : null;
  if (!res?.ok) return NextResponse.json(null, { headers: { "cache-control": "no-store" } });
  return NextResponse.json(parseVisionScore(await res.json().catch(() => null)), { headers: { "cache-control": "no-store" } });
}

export async function PUT(req: Request, { params }: { params: { matchId: string } }) {
  if (!isSupabaseConfigured) return NextResponse.json({ error: "Backend not configured." }, { status: 503 });
  const r = await load(params.matchId);
  if ("error" in r) return r.error;
  if (r.match.video_path.split("/")[0] !== r.user.id) return NextResponse.json({ error: "Only the match owner can save the score." }, { status: 403 });
  const score = parseVisionScore(await req.json().catch(() => null));
  if (!score) return NextResponse.json({ error: "Bad score." }, { status: 400 });
  const body = JSON.stringify({ ...score, savedAt: new Date().toISOString() });
  if (useR2) {
    const { r2PresignPut } = await import("../../../../../lib/storage/r2");
    const url = await r2PresignPut(r.key, "application/json", 120);
    const put = await fetch(url, { method: "PUT", body, headers: { "content-type": "application/json" } });
    if (!put.ok) return NextResponse.json({ error: "Could not save." }, { status: 502 });
  } else {
    const { error } = await r.supabase.storage.from(VIDEO_BUCKET).upload(r.key, new Blob([body], { type: "application/json" }), { upsert: true, contentType: "application/json" });
    if (error) return NextResponse.json({ error: "Could not save." }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
