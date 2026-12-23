/**
 * Study mode's off switch and limits (REQ-2026-12-23-study-mode…): the pure rules shared by the
 * admin page, the server, the student pages and the unit tests. The limits themselves are
 * enforced in the database (`study_charge`, `study_open`), whose bounds and defaults match these.
 */
import { z } from "zod";
import { clampSetting } from "@/lib/tutor-settings";

export const STUDY_MIGRATION_FILE = "supabase/migrations/20261223120000_study_mode.sql";
export const STUDY_MIGRATION_NOTICE = "Run the study mode SQL file first.";

/** What the database answers to a rating while study mode is off (`record_study_review`). */
export const STUDY_OFF = "Study mode isn't available right now.";
export const STUDY_RESTING =
  "Study mode is resting for today. You can make new cards and tests again after midnight UTC. " +
  "Reviewing your cards still works.";

export const STUDY_BOUNDS = {
  daily: { min: 1, max: 100 },
  siteDaily: { min: 1, max: 10_000 },
} as const;

/** AI generations: one set of cards or one practice test each. */
export type StudySettings = {
  /** On for students. Admins can always try study mode. */
  enabled: boolean;
  daily: { free: number; pro: number };
  siteDaily: number;
  /** True only when "No limit" was chosen: an empty or bad number never removes the limit. */
  siteUnlimited: boolean;
};

export const DEFAULT_STUDY_SETTINGS: StudySettings = {
  enabled: false,
  daily: { free: 3, pro: 10 },
  siteDaily: 200,
  siteUnlimited: false,
};

const optionalNumber = z.union([z.number(), z.string(), z.null()]).optional();

/** What the admin form sends. Empty numbers mean the default; others are clamped to the bounds. */
export const StudySettingsInput = z.object({
  enabled: z.boolean(),
  daily: z.object({ free: optionalNumber, pro: optionalNumber }),
  siteDaily: optionalNumber,
  siteUnlimited: z.boolean(),
});

export function normalizeStudySettings(input: z.infer<typeof StudySettingsInput>): StudySettings {
  const d = DEFAULT_STUDY_SETTINGS;
  return {
    enabled: input.enabled,
    daily: {
      free: clampSetting(input.daily.free, STUDY_BOUNDS.daily) ?? d.daily.free,
      pro: clampSetting(input.daily.pro, STUDY_BOUNDS.daily) ?? d.daily.pro,
    },
    siteDaily: clampSetting(input.siteDaily, STUDY_BOUNDS.siteDaily) ?? d.siteDaily,
    siteUnlimited: input.siteUnlimited,
  };
}

export type StudySettingsRow = {
  enabled: boolean;
  daily_free: number;
  daily_pro: number;
  site_daily: number;
  site_unlimited: boolean;
};

/** A missing row means the defaults: off for students, with every limit in place. */
export function studySettingsFromRow(row: StudySettingsRow | null): StudySettings {
  if (!row) return DEFAULT_STUDY_SETTINGS;
  return normalizeStudySettings({
    enabled: row.enabled === true,
    daily: { free: row.daily_free, pro: row.daily_pro },
    siteDaily: row.site_daily,
    siteUnlimited: row.site_unlimited === true,
  });
}

export function studySettingsToRow(s: StudySettings): StudySettingsRow {
  return {
    enabled: s.enabled,
    daily_free: s.daily.free,
    daily_pro: s.daily.pro,
    site_daily: s.siteDaily,
    site_unlimited: s.siteUnlimited,
  };
}

/* ---------- who may use it ---------- */

/**
 * `on`: open to this student. `preview`: off for students, but this is an admin trying it.
 * `setup`: an admin, and the SQL file hasn't been run. `off`: not available.
 */
export type StudyState = "on" | "preview" | "setup" | "off";
export type StudyAccess = { state: StudyState; dailyLimit: number };

/** `row` is what `study_access()` returned, or null when the database has no study mode yet. */
export function studyAccessFrom(
  envEnabled: boolean,
  row: { enabled?: unknown; admin?: unknown; daily_limit?: unknown } | null,
  isAdmin = row?.admin === true,
): StudyAccess {
  const dailyLimit = Number(row?.daily_limit) || 0;
  if (!envEnabled) return { state: "off", dailyLimit };
  if (!row) return { state: isAdmin ? "setup" : "off", dailyLimit };
  if (row.enabled === true) return { state: "on", dailyLimit };
  return { state: isAdmin ? "preview" : "off", dailyLimit };
}

/**
 * What a page shows. `checking`: the answer isn't known yet, or only an old one kept on this
 * device is; nothing of study mode is visible then, so it can't flash up after being turned off.
 * Offline, or when the server can't be asked, the old answer is used.
 */
export type StudyView = "open" | "closed" | "checking" | "unknown";

export function studyView(q: {
  access: StudyAccess | undefined;
  /** The answer was fetched since this page was loaded. */
  fresh: boolean;
  online: boolean;
  failed: boolean;
}): StudyView {
  const asked = q.fresh || !q.online || q.failed;
  if (!asked) return "checking";
  if (!q.access) return "unknown";
  return isStudyOpen(q.access) ? "open" : "closed";
}

export const isStudyOpen = (a: StudyAccess | undefined) =>
  a?.state === "on" || a?.state === "preview";
