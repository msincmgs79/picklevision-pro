import type { Metadata } from "next";
import "./desk.css";

export const metadata: Metadata = {
  title: "Director Desk",
  robots: { index: false, follow: false },
};

export default function AdminRoot({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
