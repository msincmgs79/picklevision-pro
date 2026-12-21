"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useDesk } from "../../lib/competition/desk/store";
import { createClient } from "../../lib/supabase/client";
import { isSupabaseConfigured } from "../../lib/supabase/config";
import type { StaffRole } from "../../lib/competition/desk/types";

type Item = { href: string; label: string; icon: string; roles?: StaffRole[]; exact?: boolean };

const MANAGERS: StaffRole[] = ["owner", "admin", "td"];
const OWNERS: StaffRole[] = ["owner", "admin"];

export default function DeskShell({ role, children }: { role: StaffRole; children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const { state, ready, who, roleLabel, demo, live, sync, toast, undo, dismissToast, reset } = useDesk();
  const liveEvent = state.events.find((e) => e.status === "live") ?? state.events.find((e) => e.status === "published");
  const board = liveEvent ? `/admin/events/${liveEvent.id}/run` : "/admin/events";

  const items: Item[] = [
    { href: "/admin", label: "Today", icon: "◉", exact: true },
    { href: "/admin/events", label: "Events", icon: "▦", roles: MANAGERS },
    { href: board, label: "Court Board", icon: "▣" },
    { href: "/admin/players", label: "Players", icon: "☺", roles: MANAGERS },
    { href: "/admin/screens", label: "Screens & stream", icon: "▭", roles: MANAGERS },
    { href: "/admin/staff", label: "Staff & activity", icon: "◎", roles: OWNERS },
    { href: "/admin/settings", label: "Club settings", icon: "⚙", roles: OWNERS },
  ].filter((i: Item) => !i.roles || i.roles.includes(role));

  const isActive = (i: Item) =>
    i.exact ? pathname === i.href : i.href === board ? pathname.endsWith("/run") : pathname.startsWith(i.href) && !(i.href === "/admin/events" && pathname.endsWith("/run"));

  async function signOut() {
    if (isSupabaseConfigured) await createClient().auth.signOut();
    router.push("/admin/login");
    router.refresh();
  }

  const tabs = [
    { href: "/admin", label: "Today", icon: "◉", exact: true },
    ...(MANAGERS.includes(role) ? [{ href: "/admin/events", label: "Events", icon: "▦" }] : []),
    { href: board, label: "Board", icon: "▣" },
    ...(MANAGERS.includes(role) ? [{ href: "/admin/players", label: "Players", icon: "☺" }] : []),
    { href: "/admin/more", label: "More", icon: "≡" },
  ] as Item[];

  return (
    <div className="dk">
      <header className="dk-top">
        <Link href="/admin" className="dk-brand" style={{ padding: 0 }}>
          <img src="/logo.png" alt="" />
          <b>
            Director <span>Desk</span>
          </b>
        </Link>
        {live && sync !== "saved" ? (
          <span className="cp-pill warn">{sync === "saving" || sync === "loading" ? "Saving…" : "Not saved"}</span>
        ) : (
          <Link href="/compete" className="btn btn-sm">View public site</Link>
        )}
      </header>

      <aside className="dk-side" aria-label="Director Desk">
        <Link href="/admin" className="dk-brand">
          <img src="/logo.png" alt="" />
          <div>
            <b>
              Director <span>Desk</span>
            </b>
            <span className="cp-mono" style={{ fontSize: 10 }}>PickleVision</span>
          </div>
        </Link>
        <div className="dk-club">
          <div style={{ fontWeight: 700, fontSize: 13.5 }}>{state.settings.name}</div>
          {liveEvent && (
            <div className="cp-mono" style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4 }}>
              {liveEvent.status === "live" && <span className="cp-live-dot" />} {liveEvent.name}
            </div>
          )}
        </div>
        {items.map((i) => (
          <Link key={i.label} href={i.href} className={"nav-link" + (isActive(i) ? " active" : "")} aria-current={isActive(i) ? "page" : undefined}>
            <span className="nav-icon">{i.icon}</span>
            {i.label}
          </Link>
        ))}
        <div className="dk-foot">
          <Link href="/compete" className="btn btn-sm" style={{ justifyContent: "center" }}>View public site ↗</Link>
          {live && (
            <span className={"cp-pill " + (sync === "saved" ? "good" : sync === "saving" || sync === "loading" ? "" : "warn")} style={{ alignSelf: "flex-start" }}>
              {sync === "saved" ? "● Saved" : sync === "saving" ? "Saving…" : sync === "loading" ? "Loading…" : sync === "offline" ? "Offline · will retry" : "Not saved · retrying"}
            </span>
          )}
          <div>
            <div className="dk-who">{who}</div>
            <div className="cp-mono" style={{ fontSize: 10 }}>{roleLabel}</div>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={signOut}>Sign out</button>
        </div>
      </aside>

      <main className="dk-main">
        {demo && (
          <div className="dk-demo" role="note">
            <b>Demo mode</b>
            <span>Sample data, saved in this browser only. Real events go live once the competition tables are added to Supabase.</span>
            <button type="button" className="dk-link" onClick={reset}>Reset demo data</button>
          </div>
        )}
        {/* Wait for saved Desk data so forms never start from stale values. */}
        {ready ? children : null}
      </main>

      <nav className="dk-tabs" aria-label="Director Desk">
        {tabs.map((t) => (
          <Link key={t.label} href={t.href} className={"mnav-link" + (isActive(t) ? " active" : "")}>
            <span className="mnav-icon">{t.icon}</span>
            {t.label}
          </Link>
        ))}
      </nav>

      {toast && (
        <div className="dk-toast" role="status" aria-live="polite">
          <span>{toast.text}</span>
          {toast.undo && (
            <button type="button" onClick={undo}>
              Undo
            </button>
          )}
          <button type="button" onClick={dismissToast} aria-label="Dismiss" style={{ color: "var(--text-dim)" }}>
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
