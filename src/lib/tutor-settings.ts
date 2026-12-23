/**
 * Concept tutor admin settings (REQ-2026-12-22-tutor-settings-in-admin-panel): the pure rules
 * for the `tutor_settings` / `tutor_class_settings` rows, their bounds and the precedence
 * "admin setting > server env > built-in default". No I/O, so the admin UI, the server and the
 * unit tests share them. The server wrapper with the database and the ≤ 60 s cache is
 * `src/lib/tutor-settings.server.ts` (`resolveTutorConfig()`).
 */
import { z } from "zod";
import {
  DEFAULT_TUTOR_STRICTNESS,
  TUTOR_LEVELS,
  TUTOR_MAX_MESSAGE_CHARS,
  TUTOR_STRICTNESS,
  type TutorLevel,
  type TutorPlan,
  type TutorStrictness,
} from "@/lib/tutor";
import {
  TUTOR_COST_DEFAULTS,
  envEnabled,
  envPositiveInt,
  parseTutorCostConfig,
  type TutorCostConfig,
} from "@/lib/tutor-cost";

/* ---------- bounds (the migration's CHECK constraints match these) ---------- */

export const TUTOR_GLOBAL_INSTRUCTIONS_MAX = 2000;
export const TUTOR_BLOCKED_TOPICS_MAX = 30;
export const TUTOR_BLOCKED_TOPIC_MAX_CHARS = 80;
export const TUTOR_SUBJECT_CONTEXT_MAX = 4000;
export const TUTOR_CLASS_RULES_MAX = 1000;

export type Bounds = { min: number; max: number };
export const TUTOR_SETTING_BOUNDS = {
  maxOutputTokens: { min: 100, max: 4000 },
  dailyMessages: { min: 1, max: 10_000 },
  dailyTokens: { min: 1000, max: 100_000_000 },
  globalDailyTokens: { min: 1000, max: 10_000_000_000 },
  perMinute: { min: 1, max: 120 },
} as const satisfies Record<string, Bounds>;

/** A whole number clamped to the bounds; null / empty / not a number means "use default". */
export function clampSetting(value: unknown, bounds: Bounds): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(/[_,\s]/g, ""));
  if (!Number.isFinite(n)) return null;
  return Math.min(bounds.max, Math.max(bounds.min, Math.round(n)));
}

/* ---------- settings shapes ---------- */

export type TutorGlobalSettings = {
  enabled: boolean;
  globalInstructions: string;
  blockedTopics: string[];
  strictness: TutorStrictness;
  /** null = use the env value or the default. */
  maxOutputTokens: Record<TutorLevel, number | null>;
  dailyMessages: Record<TutorPlan, number | null>;
  dailyTokens: Record<TutorPlan, number | null>;
  globalDailyTokens: number | null;
  perMinute: number | null;
};

export type TutorGlobalSettingsRecord = TutorGlobalSettings & {
  updatedAt: string | null;
  updatedBy: string | null;
};

export type TutorClassSettings = {
  enabled: boolean;
  subjectContext: string;
  extraRules: string;
};

export const EMPTY_TUTOR_GLOBAL_SETTINGS: TutorGlobalSettings = {
  enabled: true,
  globalInstructions: "",
  blockedTopics: [],
  strictness: DEFAULT_TUTOR_STRICTNESS,
  maxOutputTokens: { simple: null, standard: null, deep: null },
  dailyMessages: { free: null, pro: null, pro_plus: null },
  dailyTokens: { free: null, pro: null, pro_plus: null },
  globalDailyTokens: null,
  perMinute: null,
};

export const EMPTY_TUTOR_CLASS_SETTINGS: TutorClassSettings = {
  enabled: true,
  subjectContext: "",
  extraRules: "",
};

/** Tidies blocked topics: trimmed, single spaces, no empties or duplicates (case-insensitive). */
export function cleanBlockedTopics(topics: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of topics) {
    const t = raw.replace(/\s+/g, " ").trim();
    const key = t.toLowerCase();
    if (!t || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

const optionalInt = z.union([z.number(), z.string(), z.null()]).optional();

/** What the admin form sends; numbers are clamped (not rejected), text limits are hard. */
export const TutorGlobalSettingsInput = z.object({
  enabled: z.boolean(),
  globalInstructions: z.string().max(TUTOR_GLOBAL_INSTRUCTIONS_MAX),
  blockedTopics: z
    .array(z.string().max(TUTOR_BLOCKED_TOPIC_MAX_CHARS))
    .max(TUTOR_BLOCKED_TOPICS_MAX * 2),
  strictness: z.enum(TUTOR_STRICTNESS),
  maxOutputTokens: z.object({ simple: optionalInt, standard: optionalInt, deep: optionalInt }),
  dailyMessages: z.object({ free: optionalInt, pro: optionalInt, pro_plus: optionalInt }),
  dailyTokens: z.object({ free: optionalInt, pro: optionalInt, pro_plus: optionalInt }),
  globalDailyTokens: optionalInt,
  perMinute: optionalInt,
});
export type TutorGlobalSettingsInputValue = z.infer<typeof TutorGlobalSettingsInput>;

export const TutorClassSettingsInput = z.object({
  classId: z.string().uuid(),
  enabled: z.boolean(),
  subjectContext: z.string().max(TUTOR_SUBJECT_CONTEXT_MAX),
  extraRules: z.string().max(TUTOR_CLASS_RULES_MAX),
});

/** The admin preview request (prompt and optional streamed run). */
export const TutorPreviewRequestSchema = z.object({
  classId: z.string().uuid().nullable(),
  level: z.enum(TUTOR_LEVELS),
  question: z.string().max(TUTOR_MAX_MESSAGE_CHARS),
});

/**
 * Normalises the form input into settings: text trimmed, topics tidied (more than 30 is an
 * error), numbers clamped to the safe bounds.
 */
export function normalizeGlobalSettings(
  input: TutorGlobalSettingsInputValue,
): { ok: true; value: TutorGlobalSettings } | { ok: false; error: string } {
  const topics = cleanBlockedTopics(input.blockedTopics);
  if (topics.length > TUTOR_BLOCKED_TOPICS_MAX) {
    return { ok: false, error: `Add at most ${TUTOR_BLOCKED_TOPICS_MAX} blocked topics.` };
  }
  const instructions = input.globalInstructions.trim();
  if (instructions.length > TUTOR_GLOBAL_INSTRUCTIONS_MAX) {
    return { ok: false, error: "Global instructions are too long." };
  }
  const B = TUTOR_SETTING_BOUNDS;
  return {
    ok: true,
    value: {
      enabled: input.enabled,
      globalInstructions: instructions,
      blockedTopics: topics,
      strictness: input.strictness,
      maxOutputTokens: {
        simple: clampSetting(input.maxOutputTokens.simple, B.maxOutputTokens),
        standard: clampSetting(input.maxOutputTokens.standard, B.maxOutputTokens),
        deep: clampSetting(input.maxOutputTokens.deep, B.maxOutputTokens),
      },
      dailyMessages: {
        free: clampSetting(input.dailyMessages.free, B.dailyMessages),
        pro: clampSetting(input.dailyMessages.pro, B.dailyMessages),
        pro_plus: clampSetting(input.dailyMessages.pro_plus, B.dailyMessages),
      },
      dailyTokens: {
        free: clampSetting(input.dailyTokens.free, B.dailyTokens),
        pro: clampSetting(input.dailyTokens.pro, B.dailyTokens),
        pro_plus: clampSetting(input.dailyTokens.pro_plus, B.dailyTokens),
      },
      globalDailyTokens: clampSetting(input.globalDailyTokens, B.globalDailyTokens),
      perMinute: clampSetting(input.perMinute, B.perMinute),
    },
  };
}

/* ---------- database rows ---------- */

export type TutorSettingsRow = {
  enabled: boolean;
  global_instructions: string;
  blocked_topics: string[];
  strictness: string;
  max_output_tokens_simple: number | null;
  max_output_tokens_standard: number | null;
  max_output_tokens_deep: number | null;
  daily_messages_free: number | null;
  daily_messages_pro: number | null;
  /** The Pro Plus columns are absent until their SQL file has run. */
  daily_messages_pro_plus?: number | null;
  daily_tokens_free: number | null;
  daily_tokens_pro: number | null;
  daily_tokens_pro_plus?: number | null;
  global_daily_tokens: number | null;
  per_minute: number | null;
  updated_at?: string | null;
  updated_by?: string | null;
};

export type TutorClassSettingsRow = {
  class_id: string;
  enabled: boolean;
  subject_context: string;
  extra_rules: string;
  updated_at?: string | null;
  updated_by?: string | null;
};

/** A database row as settings, defensively clamped (a hand-edited row can't remove a limit). */
export function globalSettingsFromRow(row: TutorSettingsRow): TutorGlobalSettingsRecord {
  const B = TUTOR_SETTING_BOUNDS;
  const strictness = TUTOR_STRICTNESS.includes(row.strictness as TutorStrictness)
    ? (row.strictness as TutorStrictness)
    : DEFAULT_TUTOR_STRICTNESS;
  return {
    enabled: row.enabled !== false,
    globalInstructions: (row.global_instructions ?? "").slice(0, TUTOR_GLOBAL_INSTRUCTIONS_MAX),
    blockedTopics: cleanBlockedTopics(row.blocked_topics ?? [])
      .map((t) => t.slice(0, TUTOR_BLOCKED_TOPIC_MAX_CHARS))
      .slice(0, TUTOR_BLOCKED_TOPICS_MAX),
    strictness,
    maxOutputTokens: {
      simple: clampSetting(row.max_output_tokens_simple, B.maxOutputTokens),
      standard: clampSetting(row.max_output_tokens_standard, B.maxOutputTokens),
      deep: clampSetting(row.max_output_tokens_deep, B.maxOutputTokens),
    },
    dailyMessages: {
      free: clampSetting(row.daily_messages_free, B.dailyMessages),
      pro: clampSetting(row.daily_messages_pro, B.dailyMessages),
      pro_plus: clampSetting(row.daily_messages_pro_plus, B.dailyMessages),
    },
    dailyTokens: {
      free: clampSetting(row.daily_tokens_free, B.dailyTokens),
      pro: clampSetting(row.daily_tokens_pro, B.dailyTokens),
      pro_plus: clampSetting(row.daily_tokens_pro_plus, B.dailyTokens),
    },
    globalDailyTokens: clampSetting(row.global_daily_tokens, B.globalDailyTokens),
    perMinute: clampSetting(row.per_minute, B.perMinute),
    updatedAt: row.updated_at ?? null,
    updatedBy: row.updated_by ?? null,
  };
}

/** `plus`: the Pro Plus columns exist. Without them they are left out, so saving still works. */
export function globalSettingsToRow(s: TutorGlobalSettings, plus = true): TutorSettingsRow {
  return {
    enabled: s.enabled,
    global_instructions: s.globalInstructions,
    blocked_topics: s.blockedTopics,
    strictness: s.strictness,
    max_output_tokens_simple: s.maxOutputTokens.simple,
    max_output_tokens_standard: s.maxOutputTokens.standard,
    max_output_tokens_deep: s.maxOutputTokens.deep,
    daily_messages_free: s.dailyMessages.free,
    daily_messages_pro: s.dailyMessages.pro,
    daily_tokens_free: s.dailyTokens.free,
    daily_tokens_pro: s.dailyTokens.pro,
    ...(plus && {
      daily_messages_pro_plus: s.dailyMessages.pro_plus,
      daily_tokens_pro_plus: s.dailyTokens.pro_plus,
    }),
    global_daily_tokens: s.globalDailyTokens,
    per_minute: s.perMinute,
  };
}

export function classSettingsFromRow(row: TutorClassSettingsRow | null): TutorClassSettings {
  if (!row) return { ...EMPTY_TUTOR_CLASS_SETTINGS };
  return {
    enabled: row.enabled !== false,
    subjectContext: (row.subject_context ?? "").slice(0, TUTOR_SUBJECT_CONTEXT_MAX),
    extraRules: (row.extra_rules ?? "").slice(0, TUTOR_CLASS_RULES_MAX),
  };
}

/* ---------- precedence: setting > env > default ---------- */

export type TutorValueSource = "setting" | "env" | "default";
export type Sourced<T> = { value: T; source: TutorValueSource };

export const TUTOR_SOURCE_LABELS: Record<TutorValueSource, string> = {
  setting: "admin setting",
  env: "server env",
  default: "default",
};

type Env = Record<string, string | undefined>;

/** Whether an env var holds a value `envPositiveInt` accepts. */
function envHas(env: Env, name: string, max: number): boolean {
  return envPositiveInt(env[name], -1, max) !== -1;
}

function pick(setting: number | null, envValue: number, envSet: boolean): Sourced<number> {
  if (setting !== null) return { value: setting, source: "setting" };
  return { value: envValue, source: envSet ? "env" : "default" };
}

/** Pro Plus includes everything in Pro, so it never gets less, also when only Pro is raised. */
const atLeast = (value: Sourced<number>, floor: Sourced<number>) =>
  value.value < floor.value ? floor : value;

export type TutorEffectiveSources = {
  enabled: Sourced<boolean>;
  maxOutputTokens: Record<TutorLevel, Sourced<number>>;
  dailyMessages: Record<TutorPlan, Sourced<number>>;
  dailyTokens: Record<TutorPlan, Sourced<number>>;
  globalDailyTokens: Sourced<number | null>;
  perMinute: Sourced<number>;
};

export type ResolvedTutorConfig = {
  /** The effective cost guard settings used by every request. */
  cost: TutorCostConfig;
  sources: TutorEffectiveSources;
  /** The env kill switch `TUTOR_ENABLED=false` (it always wins). */
  envDisabled: boolean;
  globalInstructions: string;
  blockedTopics: string[];
  strictness: TutorStrictness;
  /** Whether the settings tables exist (the migration was applied). */
  migrated: boolean;
};

/**
 * The effective tutor configuration: each limit comes from the admin setting when set, else
 * the server env var when valid, else the built-in default; the env kill switch always wins.
 * `settings` is null when the migration hasn't been applied or the row is missing.
 */
export function resolveTutorConfigFrom(
  env: Env,
  settings: TutorGlobalSettings | null,
  migrated = settings !== null,
): ResolvedTutorConfig {
  const base = parseTutorCostConfig(env);
  const s = settings ?? EMPTY_TUTOR_GLOBAL_SETTINGS;
  const envDisabled = !envEnabled(env["TUTOR_ENABLED"]);
  const enabled: Sourced<boolean> = envDisabled
    ? { value: false, source: "env" }
    : settings
      ? { value: settings.enabled, source: "setting" }
      : { value: true, source: "default" };

  const maxOut = Object.fromEntries(
    TUTOR_LEVELS.map((level) => {
      const name = `TUTOR_MAX_OUTPUT_TOKENS_${level === "deep" ? "DEEP" : level.toUpperCase()}`;
      return [
        level,
        pick(s.maxOutputTokens[level], base.maxOutputTokens[level], envHas(env, name, 32_000)),
      ];
    }),
  ) as Record<TutorLevel, Sourced<number>>;
  const proMessages = pick(
    s.dailyMessages.pro,
    base.dailyMessages.pro,
    envHas(env, "TUTOR_DAILY_MESSAGES_PRO", 100_000),
  );
  const proTokens = pick(
    s.dailyTokens.pro,
    base.dailyTokens.pro,
    envHas(env, "TUTOR_DAILY_TOKENS_PRO", 1e9),
  );
  const dailyMessages = {
    free: pick(
      s.dailyMessages.free,
      base.dailyMessages.free,
      envHas(env, "TUTOR_DAILY_MESSAGES_FREE", 100_000),
    ),
    pro: proMessages,
    pro_plus: atLeast(
      pick(
        s.dailyMessages.pro_plus,
        base.dailyMessages.pro_plus,
        envHas(env, "TUTOR_DAILY_MESSAGES_PRO_PLUS", 100_000),
      ),
      proMessages,
    ),
  };
  const dailyTokens = {
    free: pick(
      s.dailyTokens.free,
      base.dailyTokens.free,
      envHas(env, "TUTOR_DAILY_TOKENS_FREE", 1e9),
    ),
    pro: proTokens,
    pro_plus: atLeast(
      pick(
        s.dailyTokens.pro_plus,
        base.dailyTokens.pro_plus,
        envHas(env, "TUTOR_DAILY_TOKENS_PRO_PLUS", 1e9),
      ),
      proTokens,
    ),
  };
  const globalDailyTokens: Sourced<number | null> =
    s.globalDailyTokens !== null
      ? { value: s.globalDailyTokens, source: "setting" }
      : {
          value: base.globalDailyTokens,
          source: base.globalDailyTokens === null ? "default" : "env",
        };
  const perMinute = pick(s.perMinute, base.perMinute, envHas(env, "TUTOR_PER_MINUTE", 1000));

  const cost: TutorCostConfig = {
    ...base,
    enabled: enabled.value,
    maxOutputTokens: {
      simple: maxOut.simple.value,
      standard: maxOut.standard.value,
      deep: maxOut.deep.value,
    },
    dailyMessages: {
      free: dailyMessages.free.value,
      pro: dailyMessages.pro.value,
      pro_plus: dailyMessages.pro_plus.value,
    },
    dailyTokens: {
      free: dailyTokens.free.value,
      pro: dailyTokens.pro.value,
      pro_plus: dailyTokens.pro_plus.value,
    },
    globalDailyTokens: globalDailyTokens.value,
    perMinute: perMinute.value,
  };
  return {
    cost,
    sources: {
      enabled,
      maxOutputTokens: maxOut,
      dailyMessages,
      dailyTokens,
      globalDailyTokens,
      perMinute,
    },
    envDisabled,
    globalInstructions: s.globalInstructions,
    blockedTopics: s.blockedTopics,
    strictness: s.strictness,
    migrated,
  };
}

/** The defaults the admin form shows next to empty fields. */
export const TUTOR_BUILT_IN_DEFAULTS = {
  maxOutputTokens: TUTOR_COST_DEFAULTS.maxOutputTokens,
  dailyMessages: TUTOR_COST_DEFAULTS.dailyMessages,
  dailyTokens: TUTOR_COST_DEFAULTS.dailyTokens,
  perMinute: TUTOR_COST_DEFAULTS.perMinute,
};

/* ---------- audit ---------- */

/** Long text is cut in audit details so the log stays readable. */
export const TUTOR_AUDIT_TEXT_MAX = 300;

export function truncateForAudit(value: unknown): unknown {
  if (typeof value === "string") {
    return value.length > TUTOR_AUDIT_TEXT_MAX
      ? `${value.slice(0, TUTOR_AUDIT_TEXT_MAX)}… (${value.length} chars)`
      : value;
  }
  if (Array.isArray(value)) return value.map(truncateForAudit);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, truncateForAudit(v)]));
  }
  return value;
}

/** Only the fields that changed, as `{ field: { before, after } }` (long text truncated). */
export function auditDiff(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Record<string, { before: unknown; after: unknown }> {
  const out: Record<string, { before: unknown; after: unknown }> = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
    out[key] = { before: truncateForAudit(before[key]), after: truncateForAudit(after[key]) };
  }
  return out;
}

export const TUTOR_MIGRATION_NOTICE = "Run the tutor settings migration to edit these.";
