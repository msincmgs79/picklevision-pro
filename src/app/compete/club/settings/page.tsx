import { PageIntro } from "../../../../components/competition/ui";
import { getClub } from "../../../../lib/competition/data";
import { FORMATS } from "../../../../lib/competition/scoring";

const connections = [
  ["YouTube channel", "88 Pickleball Live", true],
  ["DUPR results upload", "Not connected", false],
  ["PickleVision AI", "Clips and stats on", true],
  ["LINE notifications", "Not connected", false],
] as const;

export default function ClubSettings() {
  const club = getClub();
  return (
    <div style={{ maxWidth: 900 }}>
      <PageIntro
        eyebrow="White label"
        title="Club settings"
        sub={`How ${club.shortName} looks to players, on TVs and on stream.`}
        right={<button type="button" className="btn btn-primary">Save changes</button>}
      />
      <div className="grid" style={{ gridTemplateColumns: "repeat(2, 1fr)" }}>
        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="section-title">Identity</div>
          <div className="cp-field"><label htmlFor="cn">Club name</label><input id="cn" className="cp-input" defaultValue={club.name} /></div>
          <div className="cp-field"><label htmlFor="sn">Short name (TV &amp; overlay)</label><input id="sn" className="cp-input" defaultValue={club.shortName} /></div>
          <div className="cp-field">
            <label htmlFor="sd">Subdomain</label>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input id="sd" className="cp-input" defaultValue={club.slug} style={{ maxWidth: 110 }} />
              <span className="muted">.yourplatform.app</span>
              <span className="cp-pill good">Live</span>
            </div>
          </div>
          <div className="cp-field"><label htmlFor="cd">Custom domain</label><input id="cd" className="cp-input" placeholder="scores.88pickleball.com" /><span className="muted" style={{ fontSize: 12.5 }}>Add a CNAME record, we do the rest.</span></div>
          <div className="cp-field"><label htmlFor="bc">Brand colour</label><input id="bc" type="color" defaultValue={club.brandColor} style={{ width: 64, height: 40, background: "none", border: "1px solid var(--border-light)", borderRadius: 8 }} /></div>
        </section>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="section-title">Scoring defaults</div>
            <div className="cp-field">
              <label htmlFor="fmt">Format</label>
              <select id="fmt" className="cp-input" defaultValue="sideout11">
                {Object.entries(FORMATS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}
              </select>
            </div>
            <div className="cp-field">
              <label htmlFor="lang">Languages</label>
              <select id="lang" className="cp-input" defaultValue="en-th"><option value="en-th">English + Thai</option><option value="en">English only</option></select>
            </div>
          </section>
          <section className="card">
            <div className="section-title" style={{ marginBottom: 8 }}>Connections</div>
            {connections.map(([name, state, on], i) => (
              <div key={name} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderTop: i ? "1px solid var(--border)" : undefined }}>
                <div style={{ flex: 1 }}><div style={{ fontWeight: 600 }}>{name}</div><div className="muted" style={{ fontSize: 13 }}>{state}</div></div>
                <button type="button" className={"btn btn-sm" + (on ? "" : " btn-primary")}>{on ? "Manage" : "Connect"}</button>
              </div>
            ))}
          </section>
          <label style={{ display: "flex", gap: 10, alignItems: "center", fontWeight: 600 }}>
            <input type="checkbox" defaultChecked={club.poweredBy} style={{ width: 20, height: 20 }} /> Show “Powered by PickleVision”
          </label>
        </div>
      </div>
    </div>
  );
}
