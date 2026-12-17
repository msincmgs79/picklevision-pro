import ClubNav from "../../../components/competition/ClubNav";

// Staff area. Role checks (owner / admin / TD) come with the club_members
// table in supabase/competition.sql; until then it is visible in demo mode.
export default function ClubLayout({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <span className="cp-pill warn">Staff</span>
        <span className="cp-mono">Owner · Martin</span>
      </div>
      <ClubNav />
      {children}
    </div>
  );
}
