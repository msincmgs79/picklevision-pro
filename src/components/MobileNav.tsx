"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const left = [
  { href: "/", label: "Home", icon: "▦" },
  { href: "/matches", label: "Matches", icon: "▤" },
];
const right = [
  { href: "/compete", label: "Compete", icon: "⚑" },
  { href: "/ratings", label: "Ratings", icon: "★" },
];

// Bottom tab bar shown only on small screens (the sidebar is hidden there).
// The centre Record action is a raised FAB — the signature primary action.
// Shot Explorer is reached from the dashboard and each match, which frees this
// slot for Compete (keeps the bar at 5 destinations).
export default function MobileNav() {
  const pathname = usePathname();
  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);
  return (
    <nav className="mobile-nav">
      {left.map((i) => (
        <Link key={i.href} href={i.href} className={"mnav-link" + (isActive(i.href) ? " active" : "")}>
          <span className="mnav-icon">{i.icon}</span>
          <span>{i.label}</span>
        </Link>
      ))}
      <Link href="/matches/new" className="mnav-fab" aria-label="Upload a match">
        <span aria-hidden="true">＋</span>
      </Link>
      {right.map((i) => (
        <Link key={i.href} href={i.href} className={"mnav-link" + (isActive(i.href) ? " active" : "")}>
          <span className="mnav-icon">{i.icon}</span>
          <span>{i.label}</span>
        </Link>
      ))}
    </nav>
  );
}
