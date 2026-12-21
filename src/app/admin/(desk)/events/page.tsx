"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDesk } from "../../../../lib/competition/desk/store";
import { copyEvent } from "../../../../lib/competition/desk/actions";
import { DeskHead, EventStatusPill } from "../../../../components/desk/ui";
import type { EventStatus } from "../../../../lib/competition/desk/types";

const ORDER: EventStatus[] = ["live", "published", "draft", "finished"];
const GROUP: Record<EventStatus, string> = { live: "Running now", published: "Published", draft: "Drafts", finished: "Finished" };

export default function Events() {
  const { state, act } = useDesk();
  const router = useRouter();
  return (
    <div>
      <DeskHead
        eyebrow="Events"
        title="Your events"
        sub="Drafts stay private until you publish a draw."
        right={<Link href="/admin/events/new" className="btn btn-primary">+ New event</Link>}
      />
      {ORDER.map((st) => {
        const list = state.events.filter((e) => e.status === st).sort((a, b) => b.startDate.localeCompare(a.startDate));
        if (!list.length) return null;
        return (
          <div key={st} style={{ marginBottom: 22 }}>
            <div className="cp-mono" style={{ marginBottom: 8 }}>{GROUP[st]}</div>
            {list.map((ev) => {
              const entries = state.entries.filter((e) => e.eventId === ev.id).length;
              return (
                <div key={ev.id} className="dk-row">
                  <Link href={`/admin/events/${ev.id}${ev.status === "live" ? "/run" : ""}`} style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 15.5 }}>{ev.name || "Untitled event"}</div>
                    <div className="muted" style={{ fontSize: 13 }}>
                      {ev.startDate}{ev.endDate !== ev.startDate ? ` to ${ev.endDate}` : ""} · {ev.divisions.map((d) => d.code).join(", ") || "no divisions"} · {entries} entries
                    </div>
                  </Link>
                  <EventStatusPill ev={ev} />
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      act("Copied event", copyEvent(ev.id), { detail: ev.name });
                      router.push("/admin/events");
                    }}
                  >
                    Copy
                  </button>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
