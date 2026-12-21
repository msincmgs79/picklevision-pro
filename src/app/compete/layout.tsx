import type { Metadata } from "next";
import Link from "next/link";
import CompeteNav from "../../components/competition/CompeteNav";
import StreamButton from "../../components/competition/StreamButton";
import { Suspense } from "react";
import { getClub, liveMatches } from "../../lib/competition/data";
import { loadCompetition } from "../../lib/competition/load";
import LiveRefresh from "../../components/competition/LiveRefresh";
import ClaimProfile from "../../components/competition/ClaimProfile";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Competition",
  description: "Live courts, draws, schedules, ladders and referee scoring — powered by PickleVision.",
};

// Every Competition page shares this header + section tabs. It works signed
// out too, so fans can follow live scores from a QR code without an account.
export default async function CompeteLayout({ children }: { children: React.ReactNode }) {
  const data = await loadCompetition();
  const club = getClub();
  return (
    <div>
      <div className="cp-header">
        <Link href="/compete" className="cp-club">
          <div className="cp-club-logo" aria-hidden="true">{club.slug}</div>
          <div style={{ minWidth: 0 }}>
            <div className="cp-club-name">{club.name}</div>
            <div className="cp-mono">Competition · powered by PickleVision</div>
          </div>
        </Link>
        <Suspense fallback={null}>
          <StreamButton />
        </Suspense>
      </div>
      <CompeteNav liveCount={liveMatches().length} />
      {children}
      <LiveRefresh clubId={data.clubId} />
      <ClaimProfile live={!!data.backend} />
    </div>
  );
}
