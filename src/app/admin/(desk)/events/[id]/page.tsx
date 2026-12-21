"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useDesk } from "../../../../../lib/competition/desk/store";
import { deleteEvent, saveEvent, setEventStatus } from "../../../../../lib/competition/desk/actions";
import EventForm from "../../../../../components/desk/EventForm";
import { Modal, Section } from "../../../../../components/desk/ui";
import type { DeskEvent } from "../../../../../lib/competition/desk/types";

// Step 1: event settings. Saves as you type (with Undo), no Save button to forget.
export default function Setup({ params }: { params: { id: string } }) {
  const { state, act } = useDesk();
  const router = useRouter();
  const ev = state.events.find((e) => e.id === params.id)!;
  const [draft, setDraft] = useState<DeskEvent>(ev);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => setDraft(ev), [ev.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (JSON.stringify(draft) === JSON.stringify(ev)) return;
    const t = setTimeout(() => act("Saved event settings", saveEvent(draft), { quiet: true }), 600);
    return () => clearTimeout(t);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{ maxWidth: 820 }}>
      <p className="muted" style={{ fontSize: 13, marginBottom: 12 }}>Changes save automatically.</p>
      <EventForm ev={draft} onChange={setDraft} sections={["basics", "courts", "divisions"]} />

      <Section title="Event status" />
      <div className="card" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {ev.status !== "live" && ev.status !== "finished" && (
          <button type="button" className="btn btn-primary" onClick={() => act("Event started", setEventStatus(ev.id, "live"), { detail: ev.name })}>
            Start event day
          </button>
        )}
        {ev.status === "live" && (
          <button type="button" className="btn" onClick={() => act("Event finished", setEventStatus(ev.id, "finished"), { detail: ev.name })}>
            Mark event finished
          </button>
        )}
        {ev.status === "finished" && (
          <button type="button" className="btn" onClick={() => act("Event reopened", setEventStatus(ev.id, "live"), { detail: ev.name })}>
            Reopen event
          </button>
        )}
        <button type="button" className="btn btn-ghost" style={{ color: "var(--poor)", marginLeft: "auto" }} onClick={() => setConfirmDelete(true)}>
          Delete event
        </button>
      </div>

      {confirmDelete && (
        <Modal
          title={`Delete ${ev.name}?`}
          sub="This removes the event, its entries, draws and results. It cannot be undone."
          onClose={() => setConfirmDelete(false)}
          foot={
            <button
              type="button"
              className="btn"
              style={{ background: "var(--poor)", borderColor: "var(--poor)", color: "#1a0505" }}
              onClick={() => {
                act("Deleted event", deleteEvent(ev.id), { detail: ev.name, noUndo: true });
                router.push("/admin/events");
              }}
            >
              Delete for good
            </button>
          }
        >
          <span />
        </Modal>
      )}
    </div>
  );
}
