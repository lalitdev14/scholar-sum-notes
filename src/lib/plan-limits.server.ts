/** Reads the plan limits in use now, kept for at most a minute per server instance. */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { isTutorConfigured } from "@/lib/ai-gateway.server";
import { isMissingTableError } from "@/lib/missing-migration";
import type { PlanLimits } from "@/lib/plan-limits";
import { loadStudySettings, studyEnvEnabled } from "@/lib/study-settings.server";
import { resolveTutorConfig, settingsCacheMs } from "@/lib/tutor-settings.server";

let cache: { at: number; value: PlanLimits } | null = null;

export async function loadPlanLimits(now = Date.now()): Promise<PlanLimits> {
  if (cache && now - cache.at < settingsCacheMs()) return cache.value;
  try {
    const [tutor, study, trial] = await Promise.all([
      resolveTutorConfig(),
      loadStudySettings(),
      supabaseAdmin.from("pro_trial_settings").select("starts_at").maybeSingle(),
    ]);
    if (trial.error && !isMissingTableError(trial.error, "pro_trial_settings"))
      throw new Error(trial.error.message);
    // The card limit for Free and the trial come with the same SQL file.
    const migrated = !trial.error;
    const value: PlanLimits = {
      tutor: isTutorConfigured() && tutor.cost.enabled ? tutor.cost.dailyMessages : null,
      study:
        studyEnvEnabled() && study.settings.enabled
          ? {
              ...study.settings.daily,
              // As in study_access(): Pro Plus never gets less than Pro.
              pro_plus: Math.max(study.settings.daily.pro, study.settings.daily.pro_plus),
              freeUnit: migrated ? "cards" : "generations",
            }
          : null,
      trial: migrated && !!trial.data,
      proPlus: study.plus,
    };
    cache = { at: now, value };
    return value;
  } catch (err) {
    console.error("[plan-limits]", err instanceof Error ? err.message : err);
    return cache?.value ?? { tutor: null, study: null, trial: false, proPlus: false };
  }
}
