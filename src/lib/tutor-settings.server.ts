/**
 * Server side of the tutor admin settings (REQ-2026-12-22-tutor-settings-in-admin-panel).
 * Server-only: reads `tutor_settings` / `tutor_class_settings` with the service role (the
 * tables have RLS on and no client grants) and caches them for at most 60 s per instance.
 * When the migration hasn't been applied the tutor keeps working on env values and defaults.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { isMissingTableError } from "@/lib/missing-migration";
import {
  classSettingsFromRow,
  globalSettingsFromRow,
  resolveTutorConfigFrom,
  type ResolvedTutorConfig,
  type TutorClassSettings,
  type TutorClassSettingsRow,
  type TutorGlobalSettingsRecord,
  type TutorSettingsRow,
} from "@/lib/tutor-settings";

type Db = SupabaseClient<Database>;

/** Settings are cached per server instance for at most this long. */
export const TUTOR_SETTINGS_CACHE_MS = 60_000;

/** The cache time: `TUTOR_SETTINGS_CACHE_MS` may lower it (e.g. 0 in tests), never raise it. */
export function settingsCacheMs(): number {
  const raw = process.env["TUTOR_SETTINGS_CACHE_MS"]?.trim();
  if (!raw || !/^\d+$/.test(raw)) return TUTOR_SETTINGS_CACHE_MS;
  return Math.min(TUTOR_SETTINGS_CACHE_MS, Number(raw));
}

async function serviceDb(): Promise<Db> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

type GlobalLoad = {
  migrated: boolean;
  /** The Pro Plus columns exist (their SQL file has run). */
  plus: boolean;
  settings: TutorGlobalSettingsRecord | null;
};

let globalCache: { at: number; value: GlobalLoad } | null = null;
const classCache = new Map<string, { at: number; value: TutorClassSettings | null }>();

/** Reads the single settings row (uncached). */
export async function loadTutorGlobalSettings(db?: Db): Promise<GlobalLoad> {
  const admin = db ?? (await serviceDb());
  const { data, error } = await admin.from("tutor_settings").select("*").limit(1);
  if (error) {
    if (isMissingTableError(error, "tutor_settings"))
      return { migrated: false, plus: false, settings: null };
    throw new Error(error.message);
  }
  const row = (data?.[0] ?? null) as TutorSettingsRow | null;
  return {
    migrated: true,
    plus: !!row && "daily_messages_pro_plus" in row,
    settings: row ? globalSettingsFromRow(row) : null,
  };
}

/** Reads one class's row (uncached); null when there is none or no migration. */
export async function loadTutorClassSettings(
  classId: string,
  db?: Db,
): Promise<{ migrated: boolean; settings: TutorClassSettings | null }> {
  const admin = db ?? (await serviceDb());
  const { data, error } = await admin
    .from("tutor_class_settings")
    .select("*")
    .eq("class_id", classId)
    .limit(1);
  if (error) {
    if (isMissingTableError(error, "tutor_class_settings"))
      return { migrated: false, settings: null };
    throw new Error(error.message);
  }
  const row = (data?.[0] ?? null) as TutorClassSettingsRow | null;
  return { migrated: true, settings: row ? classSettingsFromRow(row) : null };
}

async function cachedGlobal(now: number): Promise<GlobalLoad> {
  if (globalCache && now - globalCache.at < settingsCacheMs()) return globalCache.value;
  try {
    const value = await loadTutorGlobalSettings();
    globalCache = { at: now, value };
    return value;
  } catch (err) {
    // A database hiccup must not take the tutor down: use the last value, else env/defaults.
    console.error("[tutor-settings]", err instanceof Error ? err.message : err);
    return globalCache?.value ?? { migrated: false, plus: false, settings: null };
  }
}

async function cachedClass(classId: string, now: number): Promise<TutorClassSettings | null> {
  const hit = classCache.get(classId);
  if (hit && now - hit.at < settingsCacheMs()) return hit.value;
  try {
    const { settings } = await loadTutorClassSettings(classId);
    classCache.set(classId, { at: now, value: settings });
    if (classCache.size > 5000) classCache.delete(classCache.keys().next().value!);
    return settings;
  } catch (err) {
    console.error("[tutor-settings] class", err instanceof Error ? err.message : err);
    return hit?.value ?? null;
  }
}

export type TutorRuntimeConfig = ResolvedTutorConfig & {
  /** The class's own settings (defaults when none are saved), or null for "General". */
  klass: TutorClassSettings | null;
};

/**
 * The one place the tutor's effective configuration comes from: admin settings (cached ≤ 60 s)
 * over server env over defaults, plus the class's settings when a class is given.
 */
export async function resolveTutorConfig(
  options: { classId?: string | null; fresh?: boolean; now?: number } = {},
): Promise<TutorRuntimeConfig> {
  const now = options.now ?? Date.now();
  if (options.fresh) invalidateTutorSettingsCache();
  const global = await cachedGlobal(now);
  const resolved = resolveTutorConfigFrom(process.env, global.settings, global.migrated);
  let klass: TutorClassSettings | null = null;
  if (options.classId) {
    klass = global.migrated ? await cachedClass(options.classId, now) : null;
    klass = klass ?? { enabled: true, subjectContext: "", extraRules: "" };
  }
  return { ...resolved, klass };
}

/** Forget cached settings (after an admin saves, so this instance applies them at once). */
export function invalidateTutorSettingsCache(classId?: string) {
  if (classId) classCache.delete(classId);
  else {
    globalCache = null;
    classCache.clear();
  }
}
