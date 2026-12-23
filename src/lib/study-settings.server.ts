/**
 * Server side of study mode's off switch and limits. Server-only: the settings, the counters and
 * the functions that change them are open to the service role alone, never to a browser.
 * `STUDY_ENABLED=false` turns study mode off for everyone, whatever the settings say.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import { envEnabled } from "@/lib/tutor-cost";
import {
  isMissingTableError,
  migrationFileFor,
  missingObject,
  PLUS_MIGRATION_FILE,
  TRIAL_MIGRATION_FILE,
} from "@/lib/missing-migration";
import { MAX_NEW_CARDS } from "@/lib/study-content";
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
  if (error && !isMissingTableError(error, "study_settings")) throw new Error(error.message);
  return {
    migrated: !error,
    /** The Pro Plus column exists (its SQL file has run). */
    plus: !!data && "daily_pro_plus" in data,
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
  const file = migrationFileFor(error);
  if (!file) throw new Error(error.message);
  const roles = await db.from("user_roles").select("role").eq("user_id", userId);
  const isAdmin = (roles.data ?? []).some((r) => r.role === "admin" || r.role === "super_admin");
  return studyAccessFrom(true, null, isAdmin, file);
}

/** The SQL file study mode still needs, or null when the limits in use are the newest ones. */
export async function missingStudyFile(userId: string, db: Db = supabaseAdmin) {
  const { data, error } = await db.rpc("study_access", { _user_id: userId });
  if (!error) {
    const access = (data ?? {}) as { unit?: unknown; tier?: unknown };
    if (!access.unit) return TRIAL_MIGRATION_FILE;
    return access.tier ? null : PLUS_MIGRATION_FILE;
  }
  const file = migrationFileFor(error);
  if (!file) throw new Error(error.message);
  return file;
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

type Rpc = Pick<Db, "rpc">;
type Reservation = {
  /** The most cards the AI may be asked for. */
  cards: number;
  settle: (delivered: number) => PromiseLike<{ error: { message: string } | null }>;
};

const USER_LIMIT =
  "You've reached today's limit for making cards and practice tests with AI. " +
  "It resets at midnight (UTC).";
const CARD_LIMIT =
  "You've used today's AI cards. You get more after midnight (UTC), or right away with Pro.";
const PRO_ONLY = {
  cards: "Making cards with AI is part of Pro. You can still write your own.",
  test: "Practice tests made with AI are part of Pro.",
};

/** Counts one AI call in the database, which checks the off switch, the plan and both limits. */
async function reserve(userId: string, kind: "cards" | "test", db: Rpc): Promise<Reservation> {
  let { data, error } = await db.rpc("study_reserve", { _user_id: userId, _kind: kind });
  // Until the Free card limit's SQL file has run, everything is counted as it was before.
  const before = missingObject(error) === "study_reserve";
  if (before) ({ data, error } = await db.rpc("study_charge", { _user_id: userId }));
  if (error) {
    console.error("[study] charge", error.message);
    throw new Error("Could not check your AI usage. Please try again.");
  }
  const r = (data ?? {}) as Record<"result" | "day" | "unit", string | undefined> & {
    cards?: number;
  };
  if (r.result === "pro_only") throw new Error(PRO_ONLY[kind]);
  if (r.result === "user_limit") throw new Error(r.unit === "cards" ? CARD_LIMIT : USER_LIMIT);
  if (r.result === "site_limit") throw new Error(STUDY_RESTING);
  const { day, unit } = r;
  if (r.result !== "ok" || !day) throw new Error(STUDY_OFF);
  if (before)
    return {
      cards: MAX_NEW_CARDS,
      settle: async (delivered) =>
        delivered ? { error: null } : db.rpc("study_refund", { _user_id: userId, _day: day }),
    };
  const cards = Math.min(MAX_NEW_CARDS, Number(r.cards) || 0);
  if (!unit || cards < 1) throw new Error(STUDY_OFF);
  return {
    cards,
    settle: async (delivered) =>
      delivered >= cards || (unit !== "cards" && delivered > 0)
        ? { error: null }
        : db.rpc("study_settle", {
            _user_id: userId,
            _day: day,
            _unit: unit,
            _reserved: cards,
            _delivered: delivered,
          }),
  };
}

/**
 * Counts one AI call, runs it, and gives back what wasn't delivered: the missing cards of a Free
 * student, or the whole try when it fails (the database allows three of those per student per
 * day). `generate` gets the most cards it may ask for and return. A crash in between leaves the
 * try counted, never the other way round.
 */
export async function withStudyCharge<T>(
  userId: string,
  kind: "cards" | "test",
  generate: (maxCards: number) => Promise<T[]>,
  db: Rpc = supabaseAdmin,
): Promise<T[]> {
  const reservation = await reserve(userId, kind, db);
  const settle = async (delivered: number) => {
    const { error } = await reservation.settle(delivered);
    if (error) console.error("[study] settle", error.message);
  };
  let items: T[];
  try {
    items = await generate(reservation.cards);
  } catch (err) {
    await settle(0);
    throw err;
  }
  await settle(items.length);
  return items;
}
