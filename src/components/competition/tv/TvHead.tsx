import { getClub } from "../../../lib/competition/data";

/** Shared header for TV boards: club badge, title, subtitle, follow URL. */
export default function TvHead({ title, sub }: { title: string; sub: string }) {
  const club = getClub();
  return (
    <div className="tv-head">
      <div style={{ display: "flex", alignItems: "center", gap: "1.2em" }}>
        <div className="cp-club-logo" style={{ width: "3.6em", height: "3.6em", fontSize: "1.4em" }}>{club.slug}</div>
        <div>
          <div className="tv-title">{title}</div>
          <div className="cp-mono" style={{ fontSize: "1em", marginTop: "0.4em" }}>{sub}</div>
        </div>
      </div>
      <div style={{ textAlign: "right" }}>
        <div className="cp-mono" style={{ fontSize: "1em" }}>Scan to follow</div>
        <div style={{ fontWeight: 800, fontSize: "1.5em" }}>{club.slug}.yourplatform.app</div>
      </div>
    </div>
  );
}

export function TvFoot({ left }: { left?: React.ReactNode }) {
  return (
    <div className="tv-foot" style={{ fontSize: "1.3em" }}>
      <span>{left}</span>
      <span style={{ fontWeight: 900, color: "var(--text)" }}>
        POWERED BY PICKLE<span style={{ color: "var(--primary)" }}>VISION</span>
      </span>
    </div>
  );
}
