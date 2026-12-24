import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getPlanLimits } from "@/lib/plan-limits.functions";
import { isMissingTableError } from "@/lib/missing-migration";
import { readLocalSession } from "@/lib/offline/session";
import type { PaidPlan, PlanTier } from "@/lib/plan-constants";
import {
  FREE_SUMMARIES_PER_WEEK,
  planFromUsage,
  planNow,
  tierOf,
  type MyPlan,
} from "@/lib/plan-usage";

export { PLANS, PRO_REQUIRED } from "@/lib/plan-constants";
export { trialDaysLeft, trialLabel, type MyPlan } from "@/lib/plan-usage";

/** The limits of each plan as set in Admin, for the feature lists. */
export function usePlanLimits() {
  return useQuery({
    queryKey: ["plan-limits"],
    staleTime: 60_000,
    queryFn: () => getPlanLimits(),
  });
}

/** The signed-in student's plan and how many free summaries are left this week. */
export function usePlan(enabled = true) {
  const query = useQuery({
    queryKey: ["my-plan"],
    enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<MyPlan | null> => {
      const { data, error } = await supabase.rpc("my_plan");
      if (!error && data) {
        const d = data as Record<string, unknown>;
        const asked = d["requested_plan"] === "pro_plus" ? "pro_plus" : "pro";
        return {
          plan: d["plan"] === "pro" ? "pro" : "free",
          tier: tierOf(d),
          summariesUsedThisWeek: Number(d["summaries_used_this_week"] ?? 0),
          freeSummariesPerWeek: Number(d["free_summaries_per_week"] ?? FREE_SUMMARIES_PER_WEEK),
          requestedPlan: d["pro_requested"] ? asked : null,
          canRequestPro: true,
          canRequestProPlus: "tier" in d,
          trialEndsAt: typeof d["trial_ends_at"] === "string" ? d["trial_ends_at"] : null,
        };
      }
      const { data: userData } = await supabase.auth.getUser();
      return userData.user ? planFromUsage(supabase, userData.user.id) : null;
    },
  });
  return { ...query, data: planNow(query.data) };
}

/**
 * The paid plan an admin gave the signed-in account ("free" if none), for the badge by the logo.
 * Not the same as `usePlan()`: the new-account trial and admins have Pro's features there, and
 * asking for a plan changes neither. Kept per account, so it never shows for another one.
 */
export function useApprovedTier() {
  const userId = readLocalSession()?.userId ?? null;
  return useQuery({
    queryKey: ["approved-plan", userId],
    enabled: userId !== null,
    // An approval (or its end) shows on the next page, not after the saved answer gets old.
    refetchOnMount: "always",
    queryFn: async (): Promise<PlanTier> => {
      const { data, error } = await supabase
        .from("user_plans")
        .select("*")
        .eq("user_id", userId!)
        .maybeSingle();
      if (error && !isMissingTableError(error, "user_plans")) throw error;
      return data ? tierOf(data) : "free";
    },
  });
}

/** Free summaries left this week, or null on Pro. */
export function freeSummariesLeft(p: MyPlan | null | undefined) {
  if (!p || p.plan === "pro") return null;
  return Math.max(0, p.freeSummariesPerWeek - p.summariesUsedThisWeek);
}

/**
 * Asks an admin to switch the signed-in student to Pro or Pro Plus. False when another request was
 * already waiting: one at a time.
 */
export function useRequestPlan() {
  const queryClient = useQueryClient();
  return async (wanted: PaidPlan) => {
    const { data: userData } = await supabase.auth.getUser();
    const userId = userData.user?.id;
    if (!userId) throw new Error("Sign in first.");
    const { error } = await supabase.from("pro_requests").insert({
      user_id: userId,
      // Pro is the default, and the column doesn't exist before the Pro Plus SQL file has run.
      ...(wanted === "pro_plus" && { plan: wanted }),
    });
    const waiting = error?.code === "23505";
    if (error && !waiting) throw error;
    await queryClient.invalidateQueries({ queryKey: ["my-plan"] });
    return !waiting;
  };
}
