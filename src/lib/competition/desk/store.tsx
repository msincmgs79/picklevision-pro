"use client";

// Director Desk state.
//
// Live mode (the Desk tables in supabase/desk_live.sql exist): the club's
// data is one versioned document in `desk_state`. Every change is a pure
// updater; it is applied at once on screen, then saved with the version it
// started from. If someone else saved first (another director, or a referee's
// score), the Desk reloads the latest copy, re-applies the pending changes and
// saves again, so nobody's work is lost. Realtime pushes other people's
// changes in within a second.
//
// Demo mode (tables not set up yet): the same Desk, saved in this browser.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { DESK_VERSION, seedState } from "./seed";
import type { DeskState } from "./types";
import { shortCode, uid } from "./engine";
import { toPublic } from "../publicState";
import { createClient } from "../../supabase/client";
import { isSupabaseConfigured } from "../../supabase/config";

const KEY = "pv-desk-v1";

type Updater = (s: DeskState) => DeskState;
type Toast = { id: string; text: string; undo?: DeskState; stamp?: number };
export type SyncStatus = "local" | "loading" | "saved" | "saving" | "offline" | "error";

type Ctx = {
  state: DeskState;
  ready: boolean;
  who: string;
  roleLabel: string;
  demo: boolean;
  live: boolean;
  clubId?: string;
  sync: SyncStatus;
  /** Apply a change, log it, save it, and show an Undo toast unless `quiet`. */
  act: (what: string, fn: Updater, opts?: { detail?: string; quiet?: boolean; noUndo?: boolean }) => void;
  toast: Toast | null;
  undo: () => void;
  dismissToast: () => void;
  notify: (text: string) => void;
  reset: () => void;
  loadSample: () => void;
};

const DeskContext = createContext<Ctx | null>(null);

/** A new club's starting point in live mode: settings and courts, no events. */
export function starterState(): DeskState {
  const s = seedState();
  return {
    ...s,
    events: [],
    players: [],
    entries: [],
    matches: [],
    staff: [],
    screens: [],
    audit: [],
    requests: [],
    courts: s.courts.map(({ id, number, name, hasCamera }) => ({ id, number, name, hasCamera })),
  };
}

export function DeskProvider({
  who,
  roleLabel,
  demo,
  clubId,
  children,
}: {
  who: string;
  roleLabel: string;
  demo: boolean;
  clubId?: string;
  children: React.ReactNode;
}) {
  const live = !demo && !!clubId && isSupabaseConfigured;
  const [state, setStateRaw] = useState<DeskState>(() => (live ? starterState() : seedState()));
  const [ready, setReady] = useState(false);
  const [sync, setSync] = useState<SyncStatus>(live ? "loading" : "local");
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const stateRef = useRef(state);
  const versionRef = useRef(0);
  const queue = useRef<Updater[]>([]);
  const inflight = useRef(false);
  const stamp = useRef(0); // bumps on any change that did not come from this tab's last act
  const sb = useMemo(() => (live ? createClient() : null), [live]);

  const setState = useCallback((s: DeskState) => {
    stateRef.current = s;
    setStateRaw(s);
  }, []);

  const show = useCallback((t: Toast) => {
    setToast(t);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 10000);
  }, []);

  // ---------- Live: load, subscribe, save ----------

  const fetchLatest = useCallback(async () => {
    const { data, error } = await sb!.from("desk_state").select("state, version").eq("club_id", clubId!).maybeSingle();
    if (error) throw error;
    return data as { state: DeskState; version: number } | null;
  }, [sb, clubId]);

  const flush = useCallback(async () => {
    if (!sb || inflight.current || !queue.current.length) return;
    inflight.current = true;
    setSync("saving");
    let tries = 0;
    try {
      while (queue.current.length && tries < 6) {
        tries++;
        const count = queue.current.length;
        const snap = stateRef.current;
        const { data, error } = await sb.rpc("save_desk_state", {
          p_club: clubId,
          p_expected: versionRef.current,
          p_state: snap,
          p_public: toPublic(snap),
        });
        if (!error) {
          versionRef.current = data as number;
          queue.current.splice(0, count);
          continue;
        }
        if (/version_conflict/.test(error.message)) {
          // Someone else saved first: rebuild on top of their copy.
          const latest = await fetchLatest();
          const base = latest?.state ?? starterState();
          versionRef.current = latest?.version ?? 0;
          stamp.current++;
          setState(queue.current.reduce((s, u) => u(s), base));
          continue;
        }
        throw error;
      }
      setSync(queue.current.length ? "error" : "saved");
    } catch {
      setSync(navigator.onLine ? "error" : "offline");
      setTimeout(() => flush(), 4000);
    } finally {
      inflight.current = false;
    }
  }, [sb, clubId, fetchLatest, setState]);

  useEffect(() => {
    if (!live) {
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
      return;
    }
    let alive = true;
    fetchLatest()
      .then((row) => {
        if (!alive) return;
        if (row) {
          versionRef.current = row.version;
          setState(row.state);
        } else {
          // First open for this club: create its document.
          queue.current.push((s) => s);
          flush();
        }
        setSync("saved");
        setReady(true);
      })
      .catch(() => {
        if (alive) {
          setSync("error");
          setReady(true);
        }
      });

    const ch = sb!
      .channel(`desk_state:${clubId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "desk_state", filter: `club_id=eq.${clubId}` }, (payload) => {
        const row = payload.new as { state?: DeskState; version?: number } | undefined;
        if (!row?.state || typeof row.version !== "number") return;
        if (row.version <= versionRef.current || inflight.current || queue.current.length) return;
        versionRef.current = row.version;
        stamp.current++;
        setState(row.state);
      })
      .subscribe();
    const online = () => flush();
    window.addEventListener("online", online);
    return () => {
      alive = false;
      sb!.removeChannel(ch);
      window.removeEventListener("online", online);
    };
  }, [live]); // eslint-disable-line react-hooks/exhaustive-deps

  // Demo: keep the browser copy.
  useEffect(() => {
    if (live || !ready) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* storage full or blocked: the Desk still works for this visit */
    }
  }, [state, ready, live]);

  const act: Ctx["act"] = useCallback(
    (what, fn, opts) => {
      const line = () => ({ id: uid("a"), at: new Date().toISOString(), who, what, detail: opts?.detail });
      const updater: Updater = (s) => {
        const next = fn(s);
        return { ...next, audit: [line(), ...next.audit].slice(0, 300) };
      };
      const prev = stateRef.current;
      setState(updater(prev));
      stamp.current++;
      const myStamp = stamp.current;
      if (!opts?.quiet) show({ id: uid("t"), text: opts?.detail ? `${what} · ${opts.detail}` : what, undo: opts?.noUndo ? undefined : prev, stamp: myStamp });
      if (live) {
        queue.current.push(updater);
        flush();
      }
    },
    [who, show, live, flush, setState]
  );

  const value = useMemo<Ctx>(
    () => ({
      state,
      ready,
      who,
      roleLabel,
      demo,
      live,
      clubId,
      sync,
      act,
      toast,
      undo: () => {
        const t = toast;
        setToast(null);
        if (!t?.undo) return;
        // Only undo if nothing else changed since, so a referee's score or a
        // colleague's edit is never rolled back by accident.
        if (live && t.stamp !== stamp.current) {
          show({ id: uid("t"), text: "Can't undo: something else changed since. Edit it directly instead." });
          return;
        }
        const restored = t.undo;
        act("Undid", () => restored, { detail: t.text, quiet: true });
      },
      dismissToast: () => setToast(null),
      notify: (text) => show({ id: uid("t"), text }),
      reset: () => {
        if (live) return;
        setState(seedState());
        show({ id: uid("t"), text: "Demo data reset" });
      },
      loadSample: () => {
        const sample = seedState();
        act(
          "Loaded sample event",
          (s) => ({
            ...s,
            events: [...s.events.filter((e) => !sample.events.some((x) => x.id === e.id)), ...sample.events.map((e) => ({ ...e, name: `${e.name} (sample)`, entryCode: shortCode(), entryCodeOn: false }))],
            players: [...s.players.filter((p) => !sample.players.some((x) => x.id === p.id)), ...sample.players.map((p) => ({ ...p, claimCode: shortCode() }))],
            entries: [...s.entries.filter((e) => !sample.entries.some((x) => x.id === e.id)), ...sample.entries],
            matches: [...s.matches.filter((m) => !sample.matches.some((x) => x.id === m.id)), ...sample.matches],
            courts: s.courts.length ? s.courts : sample.courts,
          }),
          { detail: "88 Winter Open, for testing. Delete it from Events when done." }
        );
      },
    }),
    [state, ready, who, roleLabel, demo, live, clubId, sync, act, toast, show, setState]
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
