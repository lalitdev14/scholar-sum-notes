import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { PaidPlan, PlanTier } from "@/lib/plan-constants";

/** Free plan: AI note summaries per week (Monday to Sunday, UTC). */
export const FREE_SUMMARIES_PER_WEEK = 3;
/** Pro plan: AI note summaries per day (UTC), the fair-use limit in `consume_summary_quota()`. */
export const PRO_SUMMARIES_PER_DAY = 20;
/** New accounts have Pro for this many days (of 24 hours), see `plan_info()`. */
export const TRIAL_DAYS = 7;

export type MyPlan = {
  /** Pro Plus counts as Pro: use this for "is this Pro", and `tier` to tell the two apart. */
  plan: "free" | "pro";
  tier: PlanTier;
  summariesUsedThisWeek: number;
  freeSummariesPerWeek: number;
  /** The plan of the request that is waiting for an admin, or null. */
  requestedPlan: PaidPlan | null;
  /** Pro can be requested (the plans are set up in the database). Otherwise "coming soon". */
  canRequestPro: boolean;
  /** Pro Plus can be requested (its SQL file has run). */
  canRequestProPlus: boolean;
  /** While Pro comes from the new-account trial: when it ends. */
  trialEndsAt: string | null;
};

/** The plan in what `my_plan()` returned. Without "tier" (older SQL files) there is no Pro Plus. */
export function tierOf(row: Record<string, unknown>): PlanTier {
  if (row["plan"] !== "pro") return "free";
  return row["tier"] === "pro_plus" ? "pro_plus" : "pro";
}

/** Days left of the Pro trial, counting the one that has begun, or null when not on it. */
export function trialDaysLeft(plan: MyPlan | null | undefined, now = Date.now()): number | null {
  const ms = plan?.trialEndsAt ? Date.parse(plan.trialEndsAt) - now : 0;
  return ms > 0 ? Math.min(TRIAL_DAYS, Math.ceil(ms / 86_400_000)) : null;
}

/**
 * The plan now: an answer read (or kept on this device) before the trial ended is Free after it.
 * One kept from before Pro Plus has no `tier`.
 */
export function planNow<P extends MyPlan | null | undefined>(plan: P, now = Date.now()): P {
  if (!plan) return plan;
  if (plan.trialEndsAt && trialDaysLeft(plan, now) === null)
    return { ...plan, plan: "free", tier: "free", trialEndsAt: null };
  return plan.tier ? plan : { ...plan, tier: plan.plan };
}

/** "Pro trial: 3 days left", or null when not on the trial. */
export function trialLabel(plan: MyPlan | null | undefined, now = Date.now()): string | null {
  const days = trialDaysLeft(plan, now);
  return days === null ? null : `Pro trial: ${days} ${days === 1 ? "day" : "days"} left`;
}

/** Monday of this week (UTC), as YYYY-MM-DD. Free summaries reset then. */
export function weekStartUtc(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

type Db = SupabaseClient<Database>;

/**
 * Plan and this week's summary count without the plans tables: admins count as Pro,
 * everyone else is Free (nobody is on a trial), and usage comes from the daily AI usage records.
 * Used by the app and by the server until the plans migration is applied.
 */
export async function planFromUsage(db: Db, userId: string): Promise<MyPlan> {
  const [{ data: roles }, { data: usage }] = await Promise.all([
    db.from("user_roles").select("role").eq("user_id", userId),
    db
      .from("ai_usage")
      .select("count")
      .eq("user_id", userId)
      .eq("feature", "summary")
      .gte("day", weekStartUtc()),
  ]);
  const admin = (roles ?? []).some((r) => ["admin", "super_admin"].includes(String(r.role)));
  return {
    plan: admin ? "pro" : "free",
    tier: admin ? "pro" : "free",
    summariesUsedThisWeek: (usage ?? []).reduce((n, r) => n + (r.count ?? 0), 0),
    freeSummariesPerWeek: FREE_SUMMARIES_PER_WEEK,
    requestedPlan: null,
    canRequestPro: false,
    canRequestProPlus: false,
    trialEndsAt: null,
  };
}
