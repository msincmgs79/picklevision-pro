"use client";

import Link from "next/link";

// Phone menu for the Desk pages that do not fit in the bottom bar.
export default function More() {
  return (
    <div>
      <h1 className="page-title" style={{ marginBottom: 14 }}>More</h1>
      <div className="dk-more">
        <Link href="/admin/screens">Screens &amp; stream <span>›</span></Link>
        <Link href="/admin/staff">Staff &amp; activity <span>›</span></Link>
        <Link href="/admin/settings">Club settings <span>›</span></Link>
        <Link href="/admin/players/import">Import players <span>›</span></Link>
        <Link href="/compete">View public site <span>↗</span></Link>
        <Link href="/compete/score">Referee screen <span>↗</span></Link>
      </div>
    </div>
  );
}
