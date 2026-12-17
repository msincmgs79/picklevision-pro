"use client";

import { usePathname } from "next/navigation";
import Sidebar from "./Sidebar";
import MobileNav from "./MobileNav";
import MobileTopBar from "./MobileTopBar";

// Screens that must fill the whole display with no app chrome: the referee
// scorer (one-handed, courtside), venue TVs (kiosk) and the stream overlay
// (transparent OBS browser source).
const FULLSCREEN = ["/score/", "/tv", "/overlay"];

export default function AppChrome({ loggedIn, children }: { loggedIn: boolean; children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  if (FULLSCREEN.some((p) => pathname.startsWith(p))) return <>{children}</>;
  if (!loggedIn) {
    return (
      <div className="app">
        <main className="main">{children}</main>
      </div>
    );
  }
  return (
    <>
      <MobileTopBar />
      <div className="app">
        <Sidebar />
        <main className="main">{children}</main>
      </div>
      <MobileNav />
    </>
  );
}
