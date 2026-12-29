// Where to put the phone. Automatic scoring only works from behind the baseline, so say it before people film or upload.
export function FilmingTips() {
  return (
    <div className="card" style={{ borderColor: "rgba(163,230,53,0.3)" }}>
      <div className="section-title">Film from behind the baseline</div>
      <p className="muted" style={{ fontSize: 13.5, marginTop: 6 }}>
        Automatic scoring only works when the camera is behind the court. From a corner or the side you still get rallies and
        player stats, but no score.
      </p>
      <ul className="muted" style={{ fontSize: 13, margin: "10px 0 0", paddingLeft: 18, lineHeight: 1.6 }}>
        <li>Stand the phone behind the baseline, in line with the middle of the court</li>
        <li>Set it at least 4 ft (1.2 m) high. Lower than that, the app misses more rallies</li>
        <li>Keep all four court corners in the picture, with room behind the near baseline so the closest players stay in view when they serve</li>
        <li>Use a tripod or fence mount, and don&apos;t move it during the game</li>
      </ul>
    </div>
  );
}
