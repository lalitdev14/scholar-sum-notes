/**
 * Study mode's off switch and limits (REQ-2026-12-23-study-mode…): the pure rules shared by the
 * admin page, the server, the student pages and the unit tests. The limits themselves are
 * enforced in the database (`study_reserve`, `study_open`), whose bounds and defaults match these.
 */
import { z } from "zod";
import type { PlanTier } from "@/lib/plan-constants";
import { STUDY_MIGRATION_FILE } from "@/lib/missing-migration";
import { clampSetting } from "@/lib/tutor-settings";
import { utcDay } from "@/lib/tutor";

export const STUDY_MIGRATION_NOTICE = "Run the study mode SQL file first.";

/** What the database answers to a rating while study mode is off (`record_study_review`). */
export const STUDY_OFF = "Study mode isn't available right now.";
export const STUDY_RESTING =
  "Study mode is resting for today. You can make new cards and tests again after midnight UTC. " +
  "Reviewing your cards still works.";

export const STUDY_BOUNDS = {
  /** Cards; 0 means AI cards are Pro only. */
  dailyFree: { min: 0, max: 100 },
  dailyPro: { min: 1, max: 100 },
  dailyProPlus: { min: 1, max: 100 },
  siteDaily: { min: 1, max: 10_000 },
} as const;

export type StudySettings = {
  /** On for students. Admins can always try study mode. */
  enabled: boolean;
  /** Free: cards made with AI. Others: AI generations (a set of cards or a practice test each). */
  daily: Record<PlanTier, number>;
  /** AI generations of everyone together. */
  siteDaily: number;
  /** True only when "No limit" was chosen: an empty or bad number never removes the limit. */
  siteUnlimited: boolean;
};

export const DEFAULT_STUDY_SETTINGS: StudySettings = {
  enabled: false,
  daily: { free: 3, pro: 10, pro_plus: 30 },
  siteDaily: 200,
  siteUnlimited: false,
};

const optionalNumber = z.union([z.number(), z.string(), z.null()]).optional();

/** What the admin form sends. Empty numbers mean the default; others are clamped to the bounds. */
export const StudySettingsInput = z.object({
  enabled: z.boolean(),
  daily: z.object({ free: optionalNumber, pro: optionalNumber, pro_plus: optionalNumber }),
  siteDaily: optionalNumber,
  siteUnlimited: z.boolean(),
});

export function normalizeStudySettings(input: z.infer<typeof StudySettingsInput>): StudySettings {
  const d = DEFAULT_STUDY_SETTINGS;
  return {
    enabled: input.enabled,
    daily: {
      free: clampSetting(input.daily.free, STUDY_BOUNDS.dailyFree) ?? d.daily.free,
      pro: clampSetting(input.daily.pro, STUDY_BOUNDS.dailyPro) ?? d.daily.pro,
      pro_plus: clampSetting(input.daily.pro_plus, STUDY_BOUNDS.dailyProPlus) ?? d.daily.pro_plus,
    },
    siteDaily: clampSetting(input.siteDaily, STUDY_BOUNDS.siteDaily) ?? d.siteDaily,
    siteUnlimited: input.siteUnlimited,
  };
}

export type StudySettingsRow = {
  enabled: boolean;
  daily_free: number;
  daily_pro: number;
  /** Absent until the Pro Plus SQL file has run. */
  daily_pro_plus?: number;
  site_daily: number;
  site_unlimited: boolean;
};

/** A missing row means the defaults: off for students, with every limit in place. */
export function studySettingsFromRow(row: StudySettingsRow | null): StudySettings {
  if (!row) return DEFAULT_STUDY_SETTINGS;
  return normalizeStudySettings({
    enabled: row.enabled === true,
    daily: { free: row.daily_free, pro: row.daily_pro, pro_plus: row.daily_pro_plus },
    siteDaily: row.site_daily,
    siteUnlimited: row.site_unlimited === true,
  });
}

/** `plus`: the Pro Plus column exists. Without it it is left out, so saving still works. */
export function studySettingsToRow(s: StudySettings, plus = true): StudySettingsRow {
  return {
    enabled: s.enabled,
    daily_free: s.daily.free,
    daily_pro: s.daily.pro,
    ...(plus && { daily_pro_plus: s.daily.pro_plus }),
    site_daily: s.siteDaily,
    site_unlimited: s.siteUnlimited,
  };
}

/* ---------- who may use it ---------- */

/**
 * `on`: open to this student. `preview`: off for students, but this is an admin trying it.
 * `setup`: an admin, and an SQL file hasn't been run. `off`: not available.
 */
export type StudyState = "on" | "preview" | "setup" | "off";
export type StudyAccess = {
  state: StudyState;
  dailyLimit: number;
  /**
   * What `dailyLimit` counts. `cards`: the Free plan, where practice tests are Pro only.
   * `generations`: Pro and admins, and everyone until the Free card limit's SQL file has run.
   */
  unit: "cards" | "generations";
  /** What is left of `dailyLimit` on `day` (UTC); null when the database doesn't say. */
  left: number | null;
  day: string | null;
  /** With `setup`: the SQL file to run. */
  missingFile?: string;
};

type AccessRow = Partial<
  Record<"enabled" | "admin" | "daily_limit" | "unit" | "left" | "day", unknown>
>;

/** `row` is what `study_access()` returned, or null when the database has no study mode yet. */
export function studyAccessFrom(
  envEnabled: boolean,
  row: AccessRow | null,
  isAdmin = row?.admin === true,
  missingFile: string = STUDY_MIGRATION_FILE,
): StudyAccess {
  const limits = {
    dailyLimit: Number(row?.daily_limit) || 0,
    unit: row?.unit === "cards" ? ("cards" as const) : ("generations" as const),
    left: typeof row?.left === "number" ? row.left : null,
    day: typeof row?.day === "string" ? row.day : null,
  };
  if (!envEnabled) return { state: "off", ...limits };
  if (!row)
    return isAdmin ? { state: "setup", ...limits, missingFile } : { state: "off", ...limits };
  if (row.enabled === true) return { state: "on", ...limits };
  return { state: isAdmin ? "preview" : "off", ...limits };
}

/** Free plan: cards this student can still make with AI today. Null when cards aren't counted. */
export function aiCardsLeft(access: StudyAccess | undefined, now = new Date()): number | null {
  if (access?.unit !== "cards") return null;
  // An answer from before midnight UTC: the count has started again.
  return access.left === null || access.day !== utcDay(now) ? access.dailyLimit : access.left;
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
