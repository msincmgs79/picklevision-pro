"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useDesk } from "../../../../../lib/competition/desk/store";
import { saveEvent } from "../../../../../lib/competition/desk/actions";
import { uid } from "../../../../../lib/competition/desk/engine";
import EventForm, { blankEvent, type FormSection } from "../../../../../components/desk/EventForm";
import { DeskHead } from "../../../../../components/desk/ui";

const STEPS: { key: FormSection; label: string }[] = [
  { key: "basics", label: "1 · Name and dates" },
  { key: "courts", label: "2 · Courts and timing" },
  { key: "divisions", label: "3 · Divisions" },
];

function Wizard() {
  const { state, act } = useDesk();
  const router = useRouter();
  const params = useSearchParams();
  const copyFrom = state.events.find((e) => e.id === params?.get("from"));
  const [ev, setEv] = useState(() =>
    copyFrom
      ? { ...copyFrom, id: uid("ev"), name: `${copyFrom.name} (copy)`, status: "draft" as const, drawsPublished: [], schedulePublished: false, divisions: copyFrom.divisions.map((d) => ({ ...d, id: uid("div") })) }
      : blankEvent(uid("ev"), state.courts.slice(0, 4).map((c) => c.id))
  );
  const [step, setStep] = useState(0);
  const lastEvent = [...state.events].sort((a, b) => b.startDate.localeCompare(a.startDate))[0];

  const problem =
    step === 0 && !ev.name.trim() ? "Give the event a name" : step === 1 && !ev.courtIds.length ? "Pick at least one court" : step === 2 && !ev.divisions.length ? "Add at least one division" : "";

  return (
    <div className="dk-wizard">
      <DeskHead
        eyebrow="New event"
        title={ev.name || "Set up an event"}
        sub="Three short steps. You can change everything later."
        right={
          !copyFrom && lastEvent ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setEv({ ...lastEvent, id: ev.id, name: `${lastEvent.name} (copy)`, status: "draft", drawsPublished: [], schedulePublished: false, divisions: lastEvent.divisions.map((d) => ({ ...d, id: uid("div") })) });
              }}
            >
              Copy last event&rsquo;s settings
            </button>
          ) : undefined
        }
      />
      <div className="dk-wiz-steps">
        {STEPS.map((s, i) => (
          <span key={s.key} className={i === step ? "on" : ""}>{s.label}</span>
        ))}
      </div>
      <EventForm ev={ev} onChange={setEv} sections={[STEPS[step].key]} />
      <div className="dk-wiz-foot">
        <button type="button" className="btn" onClick={() => (step ? setStep(step - 1) : router.push("/admin/events"))}>
          {step ? "Back" : "Cancel"}
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {problem && <span className="muted" style={{ fontSize: 13 }}>{problem}</span>}
          <button
            type="button"
            className="btn btn-primary"
            disabled={!!problem}
            onClick={() => {
              if (step < STEPS.length - 1) return setStep(step + 1);
              act("Created event", saveEvent(ev), { detail: ev.name });
              router.push(`/admin/events/${ev.id}/players`);
            }}
          >
            {step < STEPS.length - 1 ? "Next" : "Create event and add players"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Wizard />
    </Suspense>
  );
}
