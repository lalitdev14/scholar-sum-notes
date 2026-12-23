/**
 * Tells which SQL file still has to be run when the database says something doesn't exist. The
 * name in the error decides, not the feature that asked: study mode fails when `user_plans` is
 * missing, but then it is the plans file that has to be run.
 */
type DbError = { code?: string | undefined; message?: string | undefined } | null | undefined;

export const PLANS_MIGRATION_FILE = "supabase/migrations/20261117090000_plans.sql";
export const STUDY_MIGRATION_FILE = "supabase/migrations/20261223120000_study_mode.sql";
export const TRIAL_MIGRATION_FILE = "supabase/migrations/20261223150000_pro_trial_free_cards.sql";
export const PLUS_MIGRATION_FILE = "supabase/migrations/20261223200000_pro_plus.sql";

const FILES: [RegExp, string][] = [
  [
    /^(pro_trial_settings|plan_info|running_trials|study_reserve|study_settle)$/,
    TRIAL_MIGRATION_FILE,
  ],
  [/^(user_plans|pro_requests|my_plan|consume_summary_quota)$/, PLANS_MIGRATION_FILE],
  [/^(study_\w+|record_study_review)$/, STUDY_MIGRATION_FILE],
];

/**
 * The missing table or function a Postgres or PostgREST error names (without its schema), "" when
 * it doesn't say which, or null when the error is about something else.
 */
export function missingObject(error: DbError): string | null {
  if (!error) return null;
  const message = error.message ?? "";
  const missing =
    ["42P01", "42883", "PGRST205", "PGRST202"].includes(error.code ?? "") ||
    /(relation|function) .*does not exist|could not find the (table|function)/i.test(message);
  if (!missing) return null;
  const name =
    /relation "([^"]+)"/i.exec(message)?.[1] ??
    /the table '([^']+)'/i.exec(message)?.[1] ??
    /function ([\w."]+)/i.exec(message)?.[1] ??
    "";
  return name.replace(/"/g, "").split(".").pop() ?? "";
}

/** True when the error says that `table` itself doesn't exist (or doesn't say which one). */
export function isMissingTableError(error: DbError, table: string): boolean {
  const name = missingObject(error);
  return name === "" || name === table;
}

/** The SQL file that makes the missing object, or null when the error isn't about a known one. */
export function migrationFileFor(error: DbError): string | null {
  const name = missingObject(error);
  return (name && FILES.find(([pattern]) => pattern.test(name))?.[1]) || null;
}
