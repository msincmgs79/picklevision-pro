"use client";

import Link from "next/link";
import { useDesk } from "../../../../../lib/competition/desk/store";
import { DeskHead, EventStatusPill, StepBar } from "../../../../../components/desk/ui";

// Every event page shares its title and the six-step bar, so the director
// always sees where the event is and what is blocking the next step.
export default function EventLayout({ params, children }: { params: { id: string }; children: React.ReactNode }) {
  const { state, ready } = useDesk();
  const ev = state.events.find((e) => e.id === params.id);
  if (!ev) {
    return ready ? (
      <div className="dk-allgood">
        This event no longer exists. <Link href="/admin/events" style={{ color: "var(--primary)" }}>Back to events</Link>
      </div>
    ) : null;
  }
  return (
    <div>
      <DeskHead
        eyebrow={`Event · ${ev.startDate}`}
        title={ev.name || "Untitled event"}
        right={
          <>
            <EventStatusPill ev={ev} />
            <Link href="/compete" className="btn btn-sm">Public view ↗</Link>
          </>
        }
      />
      <StepBar ev={ev} />
      {children}
    </div>
  );
}
