import Link from "next/link";
import { PageIntro } from "../../../../components/competition/ui";
import { getCourts } from "../../../../lib/competition/data";

// One place for the venue tech: links to open on each TV (kiosk browser) and
// to paste into OBS as a browser source for each streamed court.
export default function Screens() {
  const streamed = getCourts().filter((c) => c.hasCamera);
  return (
    <div style={{ maxWidth: 900 }}>
      <PageIntro title="TVs & stream" sub="Open a board on any TV browser, or add an overlay to OBS. They update live from the referee's phone." />
      <div className="card" style={{ marginBottom: 16, borderColor: "rgba(163,230,53,0.45)" }}>
        <div className="eyebrow">Venue TV · recommended</div>
        <div className="section-title" style={{ marginTop: 4 }}>Rotating competition screen</div>
        <p className="muted" style={{ fontSize: 14, marginTop: 4 }}>Cycles every 15 seconds through live courts, each draw, the order of play and ladder results. Point a TV&apos;s kiosk browser at <code>/tv/show</code>.</p>
        <Link href="/tv/show?from=/compete/club/screens" className="btn btn-primary btn-sm" style={{ marginTop: 12 }}>Open rotating screen ↗</Link>
      </div>
      <div className="grid" style={{ gridTemplateColumns: "repeat(2, 1fr)" }}>
        <div className="card">
          <div className="eyebrow">Venue TV</div>
          <div className="section-title" style={{ marginTop: 4 }}>All courts board</div>
          <p className="muted" style={{ fontSize: 14, marginTop: 4 }}>8 courts, who is serving, up next, upsets and a QR code to follow.</p>
          <Link href="/tv/courts" className="btn btn-primary btn-sm" style={{ marginTop: 12 }}>Open board ↗</Link>
        </div>
        <div className="card">
          <div className="eyebrow">Venue TV</div>
          <div className="section-title" style={{ marginTop: 4 }}>Session results board</div>
          <p className="muted" style={{ fontSize: 14, marginTop: 4 }}>Ladder pools, player of the night, rating moves and AI-clip QR.</p>
          <Link href="/tv/results" className="btn btn-primary btn-sm" style={{ marginTop: 12 }}>Open board ↗</Link>
        </div>
      </div>
      <div className="cp-section-head"><h2 className="section-title">Stream score overlays (OBS browser source, 1920×1080)</h2></div>
      <div className="cp-list">
        {streamed.map((c) => (
          <div key={c.id} className="cp-row">
            <div className="cp-ct">CT {c.number}</div>
            <code style={{ flex: 1, fontSize: 13, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis" }}>/overlay/{c.number}</code>
            <Link href={`/overlay/${c.number}?preview=1`} className="btn btn-sm">Preview</Link>
          </div>
        ))}
      </div>
    </div>
  );
}
