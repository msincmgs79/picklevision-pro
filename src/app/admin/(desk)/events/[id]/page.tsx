"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useDesk } from "../../../../../lib/competition/desk/store";
import { deleteEvent, saveEvent, setEntryCode, setEventStatus, setPayOnline } from "../../../../../lib/competition/desk/actions";
import { showCode } from "../../../../../lib/competition/desk/engine";
import EventForm from "../../../../../components/desk/EventForm";
import { Modal, QR, Section } from "../../../../../components/desk/ui";
import type { DeskEvent } from "../../../../../lib/competition/desk/types";

// Step 1: event settings. Saves as you type (with Undo), no Save button to forget.
export default function Setup({ params }: { params: { id: string } }) {
  const { state, act } = useDesk();
  const router = useRouter();
  const ev = state.events.find((e) => e.id === params.id)!;
  const [draft, setDraft] = useState<DeskEvent>(ev);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const joinUrl = ev.entryCode ? `${origin}/compete/join?code=${ev.entryCode}` : "";
  const waiting = (state.requests ?? []).filter((r) => r.eventId === ev.id).length;

  useEffect(() => setDraft(ev), [ev.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const strip = ({ entryCode, entryCodeOn, payOnline, ...rest }: DeskEvent) => rest; // eslint-disable-line @typescript-eslint/no-unused-vars
    if (JSON.stringify(strip(draft)) === JSON.stringify(strip(ev))) return;
    const t = setTimeout(() => act("Saved event settings", saveEvent(draft), { quiet: true }), 600);
    return () => clearTimeout(t);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{ maxWidth: 820 }}>
      <p className="muted" style={{ fontSize: 13, marginBottom: 12 }}>Changes save automatically.</p>
      <EventForm ev={draft} onChange={setDraft} sections={["basics", "courts", "divisions"]} />

      <Section title="Players enter with a code" />
      <div className="card dk-entrycode">
        <div style={{ flex: 1, minWidth: 220 }}>
          <p style={{ margin: 0 }}>
            {ev.entryCodeOn
              ? "Open. Share the code or the link. Signed-in players pick a division and partner, and their entry comes to you to approve."
              : "Closed. Only you add players. Turn this on to let players enter themselves with a code."}
          </p>
          {ev.entryCodeOn && ev.entryCode && (
            <>
              <div className="dk-bigcode" aria-label="Entry code">{showCode(ev.entryCode)}</div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="btn" onClick={() => { navigator.clipboard?.writeText(joinUrl); act("Copied entry link", (s) => s, { quiet: true }); }}>
                  Copy entry link
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => act("New entry code", setEntryCode(ev.id, true, true), { detail: "The old code stops working" })}>
                  Make a new code
                </button>
              </div>
              {waiting > 0 && (
                <p style={{ marginTop: 10 }}>
                  <a href={`/admin/events/${ev.id}/players`}>{waiting} {waiting === 1 ? "entry is" : "entries are"} waiting for you to approve →</a>
                </p>
              )}
            </>
          )}
        </div>
        {ev.entryCodeOn && joinUrl && <QR text={joinUrl} />}
        <button
          type="button"
          className={`btn ${ev.entryCodeOn ? "" : "btn-primary"}`}
          onClick={() => act(ev.entryCodeOn ? "Closed entry code" : "Opened entry code", setEntryCode(ev.id, !ev.entryCodeOn), { detail: ev.name })}
        >
          {ev.entryCodeOn ? "Close entries" : "Open entries with a code"}
        </button>
      </div>

      {ev.entryCodeOn && (
        <label className="card dk-payonline" style={{ display: "flex", gap: 12, alignItems: "flex-start", marginTop: 10, cursor: ev.fee > 0 ? "pointer" : "default" }}>
          <input
            type="checkbox"
            checked={!!ev.payOnline && ev.fee > 0}
            disabled={!(ev.fee > 0)}
            onChange={(e) => act(e.target.checked ? "Online payment on" : "Online payment off", setPayOnline(ev.id, e.target.checked), { detail: ev.name })}
            style={{ width: 20, height: 20, marginTop: 2 }}
          />
          <span>
            <b>Players pay online when they enter</b>
            <span className="muted" style={{ display: "block", fontSize: 13, marginTop: 2 }}>
              {ev.fee > 0
                ? `They pay ฿${ev.fee.toLocaleString()} per player by card or PromptPay. Paid entries are marked paid for you. Refunds are done in Stripe.`
                : "Set an entry fee above to switch this on."}
            </span>
          </span>
        </label>
      )}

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
