"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/compete/club", label: "Event dashboard" },
  { href: "/compete/club/screens", label: "TVs & stream" },
  { href: "/compete/club/settings", label: "Club settings" },
];

export default function ClubNav() {
  const pathname = usePathname();
  return (
    <div className="tabs" style={{ marginBottom: 18, width: "fit-content", maxWidth: "100%" }}>
      {items.map((i) => (
        <Link key={i.href} href={i.href} className={"tab" + (pathname === i.href ? " active" : "")}>
          {i.label}
        </Link>
      ))}
    </div>
  );
}
