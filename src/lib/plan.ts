import type { SupabaseClient } from "@supabase/supabase-js";

// Video allowance per plan: a one-off total for Free, monthly for paid plans.
// A "video" = one full AI analysis of an uploaded match. Beyond the allowance,
// users spend top-up credits.
export const PLAN_LIMITS = { free: 1, premium: 3, premiumplus: 7, ultra: 15 } as const;
export const PLAN_LABEL = { free: "Free", premium: "Premium", premiumplus: "Premium Plus", ultra: "Ultra" } as const;
export const MAX_VIDEO_BYTES = 3 * 1024 * 1024 * 1024; // 3 GB hard cap per upload

export type Plan = keyof typeof PLAN_LIMITS;

export interface PlanState {
  plan: Plan;
  credits: number;
  videosUsed: number;
  limit: number; // allowance for the plan (Free: in total, paid: per month)
  remaining: number; // allowance remaining + credits
}

const FREE_DEFAULT: PlanState = {
  plan: "free",
  credits: 0,
  videosUsed: 0,
  limit: PLAN_LIMITS.free,
  remaining: PLAN_LIMITS.free,
};

const ULTRA_DEFAULT: PlanState = {
  plan: "ultra",
  credits: 0,
  videosUsed: 0,
  limit: PLAN_LIMITS.ultra,
  remaining: PLAN_LIMITS.ultra,
};

// TESTING: while billing/payments aren't live, treat signed-in accounts as Ultra
// so testing isn't capped at the Free 1-video limit. Set to false (or run
// supabase/profiles.sql so real per-user plans apply) before launch.
const TESTING_FORCE_ULTRA = true;
const FALLBACK: PlanState = TESTING_FORCE_ULTRA ? ULTRA_DEFAULT : FREE_DEFAULT;

// Reads the signed-in user's plan/usage. Fails OPEN (returns a usable Free
// state) if the profiles table isn't there yet or anything errors, so billing
// rollout never blocks uploads before the schema/payments are wired.
export async function getPlanState(supabase: SupabaseClient): Promise<PlanState> {
  try {
    const { data: auth } = await supabase.auth.getUser();
    const user = auth?.user;
    if (!user) return FREE_DEFAULT;
    const { data, error } = await supabase
      .from("profiles")
      .select("*") // free_video_used is missing until supabase/free_once.sql is run
      .eq("id", user.id)
      .single();
    if (error || !data) return FALLBACK;

    const plan: Plan = (data.plan in PLAN_LIMITS ? data.plan : "free") as Plan;
    let used: number;
    if (plan === "free") {
      // One free video per account, which never resets.
      used = (data.free_video_used ?? data.videos_used > 0) ? 1 : 0;
    } else {
      // If the billing period rolled over, monthly usage reads as 0.
      const monthAgo = new Date();
      monthAgo.setMonth(monthAgo.getMonth() - 1);
      used = new Date(data.period_start) < monthAgo ? 0 : data.videos_used || 0;
    }

    const limit = PLAN_LIMITS[plan];
    const credits = data.credits || 0;
    return { plan, credits, videosUsed: used, limit, remaining: Math.max(0, limit - used) + credits };
  } catch {
    return FALLBACK;
  }
}

// Atomically spends one video (plan allowance first, then a credit) via a
// SECURITY DEFINER RPC. Fails OPEN if the RPC isn't deployed yet.
export async function consumeVideo(supabase: SupabaseClient): Promise<"ok" | "denied"> {
  try {
    const { data, error } = await supabase.rpc("consume_video");
    if (error) return "ok";
    return data === "ok" ? "ok" : "denied";
  } catch {
    return "ok";
  }
}

// Spends one top-up credit for a re-run / extra analysis (the first run of each
// analysis is included with the upload; re-runs cost a credit to protect margin).
// Fails OPEN if the spend_credit RPC isn't deployed yet, so re-runs aren't
// blocked before billing is live. Returns "denied" only when the RPC is live and
// the user has no credits left.
export async function spendCredit(supabase: SupabaseClient): Promise<"ok" | "denied"> {
  try {
    const { data, error } = await supabase.rpc("spend_credit");
    if (error) return "ok";
    return data === "ok" ? "ok" : "denied";
  } catch {
    return "ok";
  }
}
