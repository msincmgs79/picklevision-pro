import { NextResponse } from "next/server";
import { createClient } from "../../../../lib/supabase/server";
import { isSupabaseConfigured } from "../../../../lib/supabase/config";
import { signedReadUrl } from "../../../../lib/storage/server";
import { visionKeys } from "../../../../lib/vision";

// Match Vision timeline for one match, read server-side from storage so the
// browser never needs cross-origin access to the bucket. 404 = not built yet.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: { matchId: string } }) {
  if (!isSupabaseConfigured) return NextResponse.json({ error: "Backend not configured." }, { status: 503 });
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  // RLS limits this to matches the user can see.
  const { data: match } = await supabase.from("matches").select("id, video_path").eq("id", params.matchId).single();
  if (!match?.video_path) return NextResponse.json({ error: "Match not found." }, { status: 404 });

  const { timeline } = visionKeys(match.video_path, match.id);
  const url = await signedReadUrl(supabase, timeline, 300);
  if (!url) return NextResponse.json({ ready: false }, { status: 404 });
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return NextResponse.json({ ready: false }, { status: 404 });
  const body = await res.text();
  return new NextResponse(body, {
    headers: { "content-type": "application/json", "cache-control": "private, max-age=60" },
  });
}
