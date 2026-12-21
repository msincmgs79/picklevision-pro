"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Section tabs for the Competition hub. Player/fan destinations first, then
// the referee entry after a spacer.
const tabs = [
  { href: "/compete", label: "Overview", exact: true },
  { href: "/compete/live", label: "Live", live: true },
  { href: "/compete/draws", label: "Draws" },
  { href: "/compete/schedule", label: "Schedule" },
  { href: "/compete/ladder", label: "Ladder" },
  { href: "/compete/me", label: "My events" },
];
// Staff tools live in the Director Desk (/admin, its own sign-in); only the
// referee entry stays here because referees score without an account.
const staff = [{ href: "/compete/score", label: "Referee" }];

export default function CompeteNav({ liveCount }: { liveCount: number }) {
  const pathname = usePathname() ?? "";
  const active = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(href + "/");
  return (
    <nav className="cp-tabs" aria-label="Competition">
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          className={"cp-tab" + (active(t.href, t.exact) ? " active" : "")}
          aria-current={active(t.href, t.exact) ? "page" : undefined}
        >
          {t.live && liveCount > 0 && <span className="cp-live-dot" aria-hidden="true" />}
          {t.label}
          {t.live && liveCount > 0 && <span className="muted" style={{ fontWeight: 500 }}>{liveCount}</span>}
        </Link>
      ))}
      <span className="cp-tab-sep" />
      {staff.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          className={"cp-tab staff" + (active(t.href) ? " active" : "")}
          aria-current={active(t.href) ? "page" : undefined}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
