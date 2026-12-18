"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { NavLinks } from "./Sidebar";
import { createClient } from "../lib/supabase/client";
import { isSupabaseConfigured } from "../lib/supabase/config";

// Shown only on small screens (the sidebar is hidden there). Tapping the
// PickleVision logo opens a slide-out menu with the full sidebar navigation,
// so every page is reachable on a phone, not just the five bottom tabs.
export default function MobileTopBar() {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState<string | null>(null);
  const pathname = usePathname();
  const router = useRouter();
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Close whenever the route changes.
  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? null));
  }, []);

  // Escape closes, body doesn't scroll behind the menu, focus moves in and back.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.querySelector<HTMLElement>("a, button")?.focus();
    const trigger = triggerRef.current;
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
      trigger?.focus();
    };
  }, [open]);

  async function signOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    setOpen(false);
    router.push("/");
    router.refresh();
  }

  return (
    <>
      <div className="mobile-topbar">
        <button
          ref={triggerRef}
          type="button"
          className="brand mtb-trigger"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          aria-expanded={open}
          aria-controls="mobile-menu"
        >
          <span className="mtb-burger" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <div className="brand-logo" style={{ width: 30, height: 30, borderRadius: 8, background: "transparent", overflow: "hidden" }}>
            <img src="/logo.png" alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
          </div>
          <div className="brand-name" style={{ fontSize: 15 }}>
            Pickle<span>Vision</span>
          </div>
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Link href="/account" className="btn btn-sm" aria-label="My account" style={{ padding: "6px 11px" }}>◎</Link>
          <Link href="/upgrade" className="btn btn-primary btn-sm">✦ Upgrade</Link>
        </div>
      </div>

      <div className={"mmenu-backdrop" + (open ? " open" : "")} onClick={() => setOpen(false)} aria-hidden="true" />
      <div
        id="mobile-menu"
        ref={panelRef}
        className={"mmenu" + (open ? " open" : "")}
        role="dialog"
        aria-modal="true"
        aria-label="Main menu"
        aria-hidden={!open}
        // Keep links out of the tab order while the menu is closed.
        {...(!open ? { inert: "" as any } : {})}
      >
        <div className="mmenu-head">
          <Link href="/" className="brand" style={{ padding: 0, gap: 9 }} onClick={() => setOpen(false)}>
            <div className="brand-logo" style={{ width: 30, height: 30, borderRadius: 8, background: "transparent", overflow: "hidden" }}>
              <img src="/logo.png" alt="PickleVision" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
            </div>
            <div className="brand-name" style={{ fontSize: 15 }}>
              Pickle<span>Vision</span>
            </div>
          </Link>
          <button type="button" className="iconbtn" onClick={() => setOpen(false)} aria-label="Close menu">✕</button>
        </div>
        <nav className="mmenu-nav" aria-label="Main">
          <NavLinks onNavigate={() => setOpen(false)} />
        </nav>
        <div className="mmenu-foot">
          <Link href="/upgrade" className="btn btn-primary" style={{ width: "100%", justifyContent: "center" }} onClick={() => setOpen(false)}>
            ✦ Upgrade plan
          </Link>
          {email ? (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 12 }}>
              <span className="muted" style={{ fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{email}</span>
              <button type="button" onClick={signOut} className="btn btn-sm">Sign out</button>
            </div>
          ) : (
            <Link href="/login" className="btn" style={{ width: "100%", justifyContent: "center", marginTop: 10 }} onClick={() => setOpen(false)}>
              Sign in
            </Link>
          )}
        </div>
      </div>
    </>
  );
}
