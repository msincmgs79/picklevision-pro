import { redirect } from "next/navigation";
import DeskShell from "../../../components/desk/DeskShell";
import { DeskProvider } from "../../../lib/competition/desk/store";
import { getDeskAccess, getDeskClubId, ROLE_LABEL, SUPER_ADMIN_LABEL } from "../../../lib/competition/desk/access";

export const dynamic = "force-dynamic";

// Every Director Desk page sits behind this check. Fans and subscribers never
// see it; they keep the public Competition pages at /compete.
export default async function DeskLayout({ children }: { children: React.ReactNode }) {
  const access = await getDeskAccess();
  if (!access.ok) {
    if (access.reason === "referee_only") redirect("/compete/score");
    redirect(access.reason === "signed_out" ? "/admin/login" : "/admin/login?denied=1");
  }
  // Live data needs the club row and the Desk tables (supabase/desk_live.sql).
  const clubId = access.demo ? undefined : await getDeskClubId();
  return (
    <DeskProvider clubId={clubId} demo={access.demo || !clubId} who={access.name} roleLabel={access.superAdmin ? SUPER_ADMIN_LABEL : ROLE_LABEL[access.role]} >
      <DeskShell role={access.role}>{children}</DeskShell>
    </DeskProvider>
  );
}
