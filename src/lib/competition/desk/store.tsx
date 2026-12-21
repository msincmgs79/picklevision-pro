"use client";

// Director Desk state. Until supabase/competition_admin.sql is applied, the
// Desk keeps its data in this browser (localStorage) so a director can try the
// whole flow. Every change goes through `act`, which records an audit line and
// offers a 10-second Undo. When the database is live, `act` becomes a call to
// the matching Supabase write and the state comes from Realtime.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { DESK_VERSION, seedState } from "./seed";
import type { DeskState } from "./types";
import { uid } from "./engine";

const KEY = "pv-desk-v1";

type Toast = { id: string; text: string; undo?: DeskState };

type Ctx = {
  state: DeskState;
  ready: boolean;
  who: string;
  roleLabel: string;
  demo: boolean;
  /** Apply a change, log it, and show an Undo toast unless `quiet`. */
  act: (what: string, fn: (s: DeskState) => DeskState, opts?: { detail?: string; quiet?: boolean; noUndo?: boolean }) => void;
  toast: Toast | null;
  undo: () => void;
  dismissToast: () => void;
  notify: (text: string) => void;
  reset: () => void;
};

const DeskContext = createContext<Ctx | null>(null);

export function DeskProvider({ who, roleLabel, demo, children }: { who: string; roleLabel: string; demo: boolean; children: React.ReactNode }) {
  const [state, setState] = useState<DeskState>(seedState);
  const [ready, setReady] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DeskState;
        if (parsed.version === DESK_VERSION) setState(parsed);
      }
    } catch {
      /* corrupt or blocked storage: start from the seed */
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* storage full or blocked: the Desk still works for this visit */
    }
  }, [state, ready]);

  const show = useCallback((t: Toast) => {
    setToast(t);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 10000);
  }, []);

  const act: Ctx["act"] = useCallback(
    (what, fn, opts) => {
      setState((prev) => {
        const next = fn(prev);
        const line = { id: uid("a"), at: new Date().toISOString(), who, what, detail: opts?.detail };
        if (!opts?.quiet) show({ id: line.id, text: opts?.detail ? `${what} · ${opts.detail}` : what, undo: opts?.noUndo ? undefined : prev });
        return { ...next, audit: [line, ...next.audit].slice(0, 300) };
      });
    },
    [who, show]
  );

  const value = useMemo<Ctx>(
    () => ({
      state,
      ready,
      who,
      roleLabel,
      demo,
      act,
      toast,
      undo: () => {
        if (toast?.undo) {
          const restored = toast.undo;
          setState(() => ({
            ...restored,
            audit: [{ id: uid("a"), at: new Date().toISOString(), who, what: "Undid", detail: toast.text }, ...restored.audit],
          }));
        }
        setToast(null);
      },
      dismissToast: () => setToast(null),
      notify: (text) => show({ id: uid("t"), text }),
      reset: () => {
        setState(seedState());
        show({ id: uid("t"), text: "Demo data reset" });
      },
    }),
    [state, ready, who, roleLabel, demo, act, toast, show]
  );

  return <DeskContext.Provider value={value}>{children}</DeskContext.Provider>;
}

export function useDesk() {
  const c = useContext(DeskContext);
  if (!c) throw new Error("useDesk outside DeskProvider");
  return c;
}

export function useEvent(id: string) {
  const { state } = useDesk();
  return state.events.find((e) => e.id === id);
}
