/**
 * Concept tutor token cost guard (REQ-2026-12-22-tutor-token-cost-guard): the pure rules for
 * output caps, input caps, daily token budgets, the per-minute burst limit, the site-wide
 * budget and the kill switch. No secrets and no I/O, so they are unit-tested directly; the
 * server reads `process.env` once per request and passes it to `parseTutorCostConfig`.
 */
import type { TutorLevel, TutorMessage, TutorPlan } from "@/lib/tutor";

/* ---------- defaults ---------- */

export const TUTOR_COST_DEFAULTS = {
  maxOutputTokens: { simple: 450, standard: 800, deep: 1300 } satisfies Record<TutorLevel, number>,
  historyMaxMessages: 8,
  historyMaxChars: 6000,
  historyAnswerMaxChars: 1500,
  notesMaxChars: 4000,
  dailyTokens: { free: 40_000, pro: 300_000, pro_plus: 900_000 } satisfies Record<
    TutorPlan,
    number
  >,
  /** Same as `TUTOR_DAILY_LIMITS` in `src/lib/tutor.ts`. */
  dailyMessages: { free: 20, pro: 200, pro_plus: 600 } satisfies Record<TutorPlan, number>,
  minTokensLeft: 500,
  perMinute: 5,
} as const;

/** The server schema accepts at most this many history messages, so env can't go higher. */
export const TUTOR_HISTORY_MESSAGES_CEILING = 12;
/** Characters per token used when the provider doesn't report usage. */
export const TUTOR_CHARS_PER_TOKEN = 4;
/** Per-answer token guess before a student has any usage today (for "answers left"). */
export const TUTOR_TOKENS_PER_ANSWER_GUESS = 2000;
/** `ai_usage.feature` holding the tokens used today (its `count` column holds tokens). */
export const TUTOR_TOKENS_FEATURE = "tutor_tokens";
/** How long the site-wide total may be cached per server instance. */
export const TUTOR_GLOBAL_CACHE_MS = 60_000;
export const TUTOR_BURST_WINDOW_MS = 60_000;

export const TUTOR_SLOW_DOWN = "Slow down a little — try again in a few seconds.";
export const TUTOR_RESTING = "The tutor is resting for today — it'll be back tomorrow.";
export const TUTOR_DISABLED = "The tutor is turned off.";
export const TUTOR_CAPPED_NOTE = "Answer shortened to save tokens. Ask 'continue' for more.";

/* ---------- env parsing ---------- */

export type TutorCostConfig = {
  enabled: boolean;
  maxOutputTokens: Record<TutorLevel, number>;
  historyMaxMessages: number;
  historyMaxChars: number;
  historyAnswerMaxChars: number;
  notesMaxChars: number;
  dailyTokens: Record<TutorPlan, number>;
  /** Messages per student per day (UTC). */
  dailyMessages: Record<TutorPlan, number>;
  minTokensLeft: number;
  perMinute: number;
  /** Site-wide tokens per day, or null for no site-wide cap. */
  globalDailyTokens: number | null;
};

type Env = Record<string, string | undefined>;

/**
 * A positive whole number from env, or the fallback: empty, non-numeric, zero, negative,
 * fractional or absurdly large values are ignored so a typo can't remove a limit.
 */
export function envPositiveInt(raw: string | undefined, fallback: number, max = 1e9): number {
  if (raw === undefined) return fallback;
  const text = raw.trim().replace(/[_,]/g, "");
  if (!/^\d+$/.test(text)) return fallback;
  const n = Number(text);
  return Number.isSafeInteger(n) && n > 0 && n <= max ? n : fallback;
}

/** `TUTOR_ENABLED`: on unless it says false / 0 / off / no / disabled. */
export function envEnabled(raw: string | undefined): boolean {
  if (raw === undefined) return true;
  return !/^(false|0|off|no|disabled)$/i.test(raw.trim());
}

export function parseTutorCostConfig(env: Env): TutorCostConfig {
  const d = TUTOR_COST_DEFAULTS;
  const globalRaw = env["TUTOR_GLOBAL_DAILY_TOKENS"];
  const global = envPositiveInt(globalRaw, 0, 1e12);
  return {
    enabled: envEnabled(env["TUTOR_ENABLED"]),
    maxOutputTokens: {
      simple: envPositiveInt(
        env["TUTOR_MAX_OUTPUT_TOKENS_SIMPLE"],
        d.maxOutputTokens.simple,
        32_000,
      ),
      standard: envPositiveInt(
        env["TUTOR_MAX_OUTPUT_TOKENS_STANDARD"],
        d.maxOutputTokens.standard,
        32_000,
      ),
      deep: envPositiveInt(env["TUTOR_MAX_OUTPUT_TOKENS_DEEP"], d.maxOutputTokens.deep, 32_000),
    },
    historyMaxMessages: envPositiveInt(
      env["TUTOR_HISTORY_MAX_MESSAGES"],
      d.historyMaxMessages,
      TUTOR_HISTORY_MESSAGES_CEILING,
    ),
    historyMaxChars: envPositiveInt(env["TUTOR_HISTORY_MAX_CHARS"], d.historyMaxChars, 200_000),
    historyAnswerMaxChars: envPositiveInt(
      env["TUTOR_HISTORY_ANSWER_MAX_CHARS"],
      d.historyAnswerMaxChars,
      12_000,
    ),
    notesMaxChars: envPositiveInt(env["TUTOR_NOTES_MAX_CHARS"], d.notesMaxChars, 50_000),
    dailyTokens: {
      free: envPositiveInt(env["TUTOR_DAILY_TOKENS_FREE"], d.dailyTokens.free),
      pro: envPositiveInt(env["TUTOR_DAILY_TOKENS_PRO"], d.dailyTokens.pro),
      pro_plus: envPositiveInt(env["TUTOR_DAILY_TOKENS_PRO_PLUS"], d.dailyTokens.pro_plus),
    },
    dailyMessages: {
      free: envPositiveInt(env["TUTOR_DAILY_MESSAGES_FREE"], d.dailyMessages.free, 100_000),
      pro: envPositiveInt(env["TUTOR_DAILY_MESSAGES_PRO"], d.dailyMessages.pro, 100_000),
      pro_plus: envPositiveInt(
        env["TUTOR_DAILY_MESSAGES_PRO_PLUS"],
        d.dailyMessages.pro_plus,
        100_000,
      ),
    },
    minTokensLeft: envPositiveInt(env["TUTOR_MIN_TOKENS_LEFT"], d.minTokensLeft),
    perMinute: envPositiveInt(env["TUTOR_PER_MINUTE"], d.perMinute, 1000),
    globalDailyTokens: global > 0 ? global : null,
  };
}

/* ---------- input caps ---------- */

export type HistoryLimits = Pick<
  TutorCostConfig,
  "historyMaxMessages" | "historyMaxChars" | "historyAnswerMaxChars"
>;

function shorten(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

/**
 * The history the model actually gets: the newest messages within the count and total
 * character limits, earlier tutor answers shortened, starting with a student message. The
 * latest question is always kept (its own length is capped separately at 2,000 characters).
 */
export function fitTutorHistory(
  messages: readonly TutorMessage[],
  limits: HistoryLimits,
): TutorMessage[] {
  const clean = messages
    .filter((m) => (m.role === "user" || m.role === "assistant") && m.content.trim())
    .map((m) => ({
      role: m.role,
      content:
        m.role === "assistant" ? shorten(m.content, limits.historyAnswerMaxChars) : m.content,
    }));
  const recent = clean.slice(-Math.max(1, limits.historyMaxMessages));
  const kept: TutorMessage[] = [];
  let chars = 0;
  for (let i = recent.length - 1; i >= 0; i--) {
    const m = recent[i]!;
    if (kept.length > 0 && chars + m.content.length > limits.historyMaxChars) break;
    kept.unshift(m);
    chars += m.content.length;
  }
  while (kept.length > 1 && kept[0]!.role !== "user") kept.shift();
  return kept;
}

/** Total characters of a history (for checks and estimates). */
export function historyChars(messages: readonly TutorMessage[]): number {
  return messages.reduce((n, m) => n + m.content.length, 0);
}

/* ---------- token accounting ---------- */

export function estimateTokens(chars: number): number {
  return chars > 0 ? Math.ceil(chars / TUTOR_CHARS_PER_TOKEN) : 0;
}

export type ReportedUsage =
  { inputTokens?: number | undefined; outputTokens?: number | undefined } | null | undefined;

const validCount = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= 0;

/**
 * Tokens to charge for one answer: the provider's reported input + output where present,
 * otherwise ~4 characters per token of the prompt sent and the text streamed. Used for
 * finished, stopped (aborted) and cut-off answers alike.
 */
export function tokensToCharge(input: {
  usage?: ReportedUsage;
  promptChars: number;
  outputChars: number;
}): number {
  const i = validCount(input.usage?.inputTokens)
    ? input.usage!.inputTokens!
    : estimateTokens(input.promptChars);
  const o = validCount(input.usage?.outputTokens)
    ? input.usage!.outputTokens!
    : estimateTokens(input.outputChars);
  return Math.max(1, Math.ceil(i + o));
}

/**
 * Held from the budget before the model is called (prompt estimate + the level's output cap),
 * then corrected to the real figure afterwards. Holding first means parallel requests can't
 * all pass a nearly-used budget, and a server that dies mid-answer over-counts rather than
 * under-counts.
 */
export function tokenReservation(promptChars: number, maxOutputTokens: number): number {
  return estimateTokens(promptChars) + maxOutputTokens;
}

/* ---------- budget decisions ---------- */

export function tutorTokenDecision(config: TutorCostConfig, plan: TutorPlan, usedToday: number) {
  const limit = config.dailyTokens[plan] ?? config.dailyTokens.free;
  const used = Math.max(0, Math.floor(usedToday || 0));
  const remaining = Math.max(0, limit - used);
  return { allowed: remaining >= config.minTokensLeft, limit, used, remaining };
}

export function tutorTokenLimitMessage(plan: TutorPlan): string {
  return plan !== "free"
    ? "You've used today's tutor allowance. It resets at midnight (UTC)."
    : "You've used today's free tutor allowance. It resets at midnight (UTC) — Pro gives you much more.";
}

export function globalBudgetDecision(config: TutorCostConfig, usedToday: number) {
  if (config.globalDailyTokens === null) return { allowed: true, remaining: null as number | null };
  const remaining = Math.max(0, config.globalDailyTokens - Math.max(0, usedToday));
  return { allowed: remaining >= config.minTokensLeft, remaining: remaining as number | null };
}

/**
 * "X answers left today": the tighter of the messages left and the answers the tokens left
 * will roughly cover (at the student's own average today, or a typical answer size).
 */
export function answersLeft(input: {
  messagesRemaining: number;
  tokensRemaining: number;
  tokensUsed: number;
  messagesUsed: number;
  minTokensLeft: number;
}): number {
  const messages = Math.max(0, Math.floor(input.messagesRemaining));
  if (input.tokensRemaining < input.minTokensLeft) return 0;
  const avg =
    input.messagesUsed > 0 && input.tokensUsed > 0
      ? Math.max(1, input.tokensUsed / input.messagesUsed)
      : TUTOR_TOKENS_PER_ANSWER_GUESS;
  const byTokens = Math.max(1, Math.floor(input.tokensRemaining / avg));
  return Math.min(messages, byTokens);
}

export function answersLeftLabel(n: number): string {
  return `${n} ${n === 1 ? "answer" : "answers"} left today`;
}

/* ---------- burst limiter ---------- */

/**
 * Sliding one-minute window per user, kept in this server instance's memory. Simple and free
 * (no DB write per message); with several instances a user could get a few more per minute,
 * which the DB-enforced daily message and token budgets still bound.
 */
export function createBurstLimiter(windowMs = TUTOR_BURST_WINDOW_MS, maxKeys = 10_000) {
  const hits = new Map<string, number[]>();
  return {
    take(key: string, limit: number, now = Date.now()) {
      const since = now - windowMs;
      const recent = (hits.get(key) ?? []).filter((t) => t > since);
      if (recent.length >= limit) {
        hits.set(key, recent);
        return { allowed: false, retryAfterMs: Math.max(1000, recent[0]! + windowMs - now) };
      }
      recent.push(now);
      hits.delete(key); // re-insert so the Map stays ordered by last use
      hits.set(key, recent);
      if (hits.size > maxKeys) {
        for (const k of hits.keys()) {
          if (hits.size <= maxKeys) break;
          hits.delete(k);
        }
      }
      return { allowed: true, retryAfterMs: 0 };
    },
    /** Gives back the last hit (the request was refused for another reason before any work). */
    undo(key: string) {
      const list = hits.get(key);
      if (list?.length) list.pop();
    },
    reset() {
      hits.clear();
    },
  };
}

/* ---------- end-of-answer trailer ---------- */

/**
 * A capped answer ends with this control character plus a small JSON object, so the panel
 * can show the "Answer shortened" note. The server strips the character from model text.
 */
export const TUTOR_TRAILER_MARK = "\u001e";

export type TutorTrailer = { capped?: boolean };

export function tutorTrailer(trailer: TutorTrailer): string {
  return TUTOR_TRAILER_MARK + JSON.stringify(trailer);
}

export function parseTutorTrailer(raw: string): TutorTrailer {
  try {
    const data = JSON.parse(raw) as unknown;
    return data && typeof data === "object"
      ? { capped: (data as TutorTrailer).capped === true }
      : {};
  } catch {
    return {};
  }
}
