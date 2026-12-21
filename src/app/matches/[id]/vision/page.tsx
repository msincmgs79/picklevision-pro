import Link from "next/link";
import { notFound } from "next/navigation";
import { isSupabaseConfigured } from "../../../../lib/supabase/config";
import { createClient } from "../../../../lib/supabase/server";
import { signedReadUrl } from "../../../../lib/storage/server";
import { visionKeys } from "../../../../lib/vision";
import MatchVision from "../../../../components/vision/MatchVision";

export const dynamic = "force-dynamic";

export default async function MatchVisionPage({ params }: { params: { id: string } }) {
  if (!isSupabaseConfigured) {
    return (
      <div>
        <h1 className="page-title">Match Vision</h1>
        <p className="page-sub">Connect Supabase to view uploaded matches.</p>
      </div>
    );
  }
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return (
      <div>
        <h1 className="page-title">Sign in required</h1>
        <Link href="/login" className="btn btn-primary" style={{ marginTop: 14 }}>Sign in →</Link>
      </div>
    );
  }
  const { data: match } = await supabase.from("matches").select("*").eq("id", params.id).single();
  if (!match) notFound();

  let videoUrl: string | null = null;
  let overlayUrl: string | null = null;
  if (match.video_path) {
    videoUrl = await signedReadUrl(supabase, match.video_path, 4 * 60 * 60);
    overlayUrl = await signedReadUrl(supabase, visionKeys(match.video_path, match.id).overlay, 4 * 60 * 60);
  }

  return (
    <MatchVision
      match={{
        id: match.id,
        title: match.title || "Match",
        team: match.team || null,
        opponent: match.opponent || null,
        video_path: match.video_path || null,
        court_corners: Array.isArray(match.court_corners) ? match.court_corners : [],
        player_names: match.player_names || {},
      }}
      videoUrl={videoUrl}
      overlayUrl={overlayUrl}
    />
  );
}
