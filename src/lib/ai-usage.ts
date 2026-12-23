/**
 * Shared by the AI server functions: friendly provider errors and the per-user daily limit
 * (counted in the database by `consume_ai_quota`).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

/** Turns AI provider failures into a message a student can act on. */
export function aiError(err: unknown, fallback: string): Error {
  const text =
    err instanceof Error
      ? `${err.message} ${String((err as { cause?: unknown }).cause ?? "")}`
      : String(err);
  const status =
    (err as { statusCode?: number; lastError?: { statusCode?: number } })?.lastError?.statusCode ??
    (err as { statusCode?: number })?.statusCode;
  if (status === 429 || /too many requests|rate limit|quota|resource.?exhausted/i.test(text)) {
    return new Error("The AI is busy right now (too many requests). Please try again in a minute.");
  }
  return new Error(fallback);
}

const QUOTA_LABELS = {
  summary: "AI summaries",
  handwriting: "handwriting conversions",
  slide_overview: "slide overviews",
  audio: "AI audio transcription",
  study: "making cards and practice tests with AI",
} as const;

/**
 * Counts one use of an AI feature against the signed-in user's daily limit (enforced in
 * the database) and throws a friendly error when the limit is reached.
 */
export async function chargeAiQuota(
  supabase: SupabaseClient<Database>,
  feature: keyof typeof QUOTA_LABELS,
) {
  const { data, error } = await supabase.rpc("consume_ai_quota", { _feature: feature });
  if (error) {
    console.error("[ai-quota]", error.message);
    throw new Error("Could not check your AI usage. Please try again.");
  }
  if (!data) {
    throw new Error(
      `You've reached today's limit for ${QUOTA_LABELS[feature]}. It resets at midnight (UTC).`,
    );
  }
}
