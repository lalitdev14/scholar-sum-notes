/**
 * Server side of study mode's off switch and limits. Server-only: the settings, the counters and
 * the functions that change them are open to the service role alone, never to a browser.
 * `STUDY_ENABLED=false` turns study mode off for everyone, whatever the settings say.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import { envEnabled } from "@/lib/tutor-cost";
import { isMissingTableError } from "@/lib/tutor-settings";
import {
  isStudyOpen,
  STUDY_OFF,
  STUDY_RESTING,
  studyAccessFrom,
  studySettingsFromRow,
  type StudyAccess,
} from "@/lib/study-settings";

type Db = SupabaseClient<Database>;

export const studyEnvEnabled = () => envEnabled(process.env["STUDY_ENABLED"]);

export async function loadStudySettings(db: Db = supabaseAdmin) {
  const { data, error } = await db.from("study_settings").select("*").maybeSingle();
  if (error && !isMissingTableError(error)) throw new Error(error.message);
  return {
    migrated: !error,
    settings: studySettingsFromRow(data),
    updatedAt: data?.updated_at ?? null,
    updatedBy: data?.updated_by ?? null,
  };
}

/** Today's (UTC) AI generations for the whole site. */
export async function loadStudyUsage(db: Db = supabaseAdmin) {
  const today = new Date().toISOString().slice(0, 10);
  const [total, students] = await Promise.all([
    db.from("study_usage_days").select("calls, failed").eq("day", today).maybeSingle(),
    db.from("study_usage").select("user_id", { count: "exact", head: true }).eq("day", today),
  ]);
  const error = total.error ?? students.error;
  if (error) throw new Error(error.message);
  return {
    calls: total.data?.calls ?? 0,
    failed: total.data?.failed ?? 0,
    people: students.count ?? 0,
  };
}

/** Whether this person may use study mode now, and their daily limit. */
export async function loadStudyAccess(
  userId: string,
  db: Db = supabaseAdmin,
): Promise<StudyAccess> {
  if (!studyEnvEnabled()) return studyAccessFrom(false, null);
  const { data, error } = await db.rpc("study_access", { _user_id: userId });
  if (!error) return studyAccessFrom(true, data as Record<string, unknown>);
  if (!isMissingTableError(error)) throw new Error(error.message);
  const roles = await db.from("user_roles").select("role").eq("user_id", userId);
  const isAdmin = (roles.data ?? []).some((r) => r.role === "admin" || r.role === "super_admin");
  return studyAccessFrom(true, null, isAdmin);
}

export async function assertStudyOpen(userId: string) {
  let access: StudyAccess;
  try {
    access = await loadStudyAccess(userId);
  } catch (err) {
    console.error("[study] access", err);
    throw new Error("Could not check study mode. Please try again.");
  }
  if (!isStudyOpen(access)) throw new Error(STUDY_OFF);
}

/**
 * Counts one AI generation, runs it, and gives the try back when it fails (the database allows
 * three of those per student per day). The database checks the off switch and both limits again
 * while counting. A crash in between leaves the try counted, never the other way round.
 */
export async function withStudyCharge<T>(
  userId: string,
  generate: () => Promise<T>,
  db: Pick<Db, "rpc"> = supabaseAdmin,
): Promise<T> {
  const { data, error } = await db.rpc("study_charge", { _user_id: userId });
  if (error) {
    console.error("[study] charge", error.message);
    throw new Error("Could not check your AI usage. Please try again.");
  }
  const charge = data as { result?: string; day?: string } | null;
  if (charge?.result === "user_limit")
    throw new Error(
      "You've reached today's limit for making cards and practice tests with AI. " +
        "It resets at midnight (UTC).",
    );
  if (charge?.result === "site_limit") throw new Error(STUDY_RESTING);
  if (charge?.result !== "ok" || !charge.day) throw new Error(STUDY_OFF);
  try {
    return await generate();
  } catch (err) {
    const refund = await db.rpc("study_refund", { _user_id: userId, _day: charge.day });
    if (refund.error) console.error("[study] refund", refund.error.message);
    throw err;
  }
}
