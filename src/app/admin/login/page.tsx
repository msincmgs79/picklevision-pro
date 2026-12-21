"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { createClient } from "../../../lib/supabase/client";
import { isSupabaseConfigured } from "../../../lib/supabase/config";

// Director Desk sign-in. Same accounts as the rest of PickleVision, but there
// is no sign-up here: staff are invited by the club owner, and the Desk checks
// their club role on every page.
function DeskLogin() {
  const router = useRouter();
  const params = useSearchParams();
  const denied = params?.get("denied") === "1";
  const [mode, setMode] = useState<"password" | "link">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: "error" | "ok"; text: string } | null>(
    denied ? { type: "error", text: "This area is for tournament staff. Ask the club owner to invite you, or sign in with your staff email." } : null
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!isSupabaseConfigured) {
      router.push("/admin");
      return;
    }
    setBusy(true);
    setMsg(null);
    const supabase = createClient();
    try {
      if (mode === "link") {
        const { error } = await supabase.auth.signInWithOtp({
          email,
          options: { shouldCreateUser: false, emailRedirectTo: `${location.origin}/auth/callback?next=/admin` },
        });
        if (error) throw error;
        setMsg({ type: "ok", text: "If that email belongs to club staff, a sign-in link is on its way." });
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.push("/admin");
        router.refresh();
      }
    } catch (err: any) {
      setMsg({ type: "error", text: err?.message || "Something went wrong." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dk-login">
      <div className="dk-login-card">
        <Link href="/" className="dk-brand" style={{ marginBottom: 18, padding: 0 }}>
          <img src="/logo.png" alt="" />
          <b>
            Director <span>Desk</span>
          </b>
        </Link>
        <div className="eyebrow">Tournament staff</div>
        <h1 className="page-title" style={{ marginTop: 6 }}>Sign in to run your event</h1>
        <p className="page-sub">Events, players, draws, courts, referees and venue screens in one place.</p>

        <form onSubmit={submit} className="card" style={{ marginTop: 18, display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="dk-seg" role="tablist" aria-label="Sign-in method">
            <button type="button" className={mode === "password" ? "on" : ""} onClick={() => setMode("password")}>Password</button>
            <button type="button" className={mode === "link" ? "on" : ""} onClick={() => setMode("link")}>Email me a link</button>
          </div>
          <div className="cp-field">
            <label htmlFor="dk-email">Staff email</label>
            <input id="dk-email" className="cp-input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@club.com" />
          </div>
          {mode === "password" && (
            <div className="cp-field">
              <label htmlFor="dk-pass">Password</label>
              <input id="dk-pass" className="cp-input" type="password" required minLength={6} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
          )}
          {msg && (
            <div role="status" style={{ fontSize: 13.5, fontWeight: 600, color: msg.type === "error" ? "var(--poor)" : "var(--excellent)" }}>
              {msg.text}
            </div>
          )}
          <button className="btn btn-primary" type="submit" disabled={busy} style={{ justifyContent: "center", minHeight: 48 }}>
            {busy ? "…" : mode === "link" ? "Send sign-in link" : "Sign in"}
          </button>
          {mode === "password" && (
            <Link href="/login" className="muted" style={{ fontSize: 13 }}>
              Forgot password?
            </Link>
          )}
        </form>

        <div className="card" style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontWeight: 700 }}>Refereeing a match?</div>
          <div className="muted" style={{ fontSize: 13.5 }}>No account needed. Scan the QR on your court or type the code from the desk.</div>
          <Link href="/compete/score" className="btn btn-sm" style={{ alignSelf: "flex-start" }}>Enter referee code</Link>
        </div>
        <p className="muted" style={{ fontSize: 13, marginTop: 16 }}>
          Just watching? <Link href="/compete" style={{ color: "var(--primary)" }}>Live scores and draws</Link> are open to everyone.
        </p>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <DeskLogin />
    </Suspense>
  );
}
