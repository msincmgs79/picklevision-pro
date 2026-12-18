"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

// "Stream to TV" — shown only on Competition screens that make sense on a
// venue TV. It opens /tv/show, which rotates through the display screens,
// starting on the one you were looking at.
const STREAMABLE: Record<string, string> = {
  "/compete": "live",
  "/compete/live": "live",
  "/compete/draws": "draws",
  "/compete/schedule": "schedule",
  "/compete/ladder": "ladder",
};

export default function StreamButton() {
  const pathname = usePathname() ?? "";
  const params = useSearchParams();
  const start = STREAMABLE[pathname];
  if (!start) return null;
  const q = new URLSearchParams({ start, from: pathname });
  const d = params?.get("d");
  if (start === "draws" && d) q.set("d", d);
  return (
    <Link
      href={`/tv/show?${q.toString()}`}
      className="btn btn-sm"
      title="Show on a TV, rotating through live courts, draws, order of play and ladder results"
      style={{ flexShrink: 0 }}
    >
      <span aria-hidden="true">▭</span> Stream to TV
    </Link>
  );
}
