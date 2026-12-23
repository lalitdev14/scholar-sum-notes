/**
 * Concept tutor server logic (REQ-2026-12-22-subject-concept-tutor-chatbot), used by the
 * `/api/tutor/chat` server route. Server-only: it reads the AI keys and the service role.
 *
 *  - Auth: the student's Supabase access token (Bearer), verified like `requireSupabaseAuth`.
 *  - Limits: `ai_usage` rows with feature `tutor` (Free 20 / Pro 200 a day, UTC), written with
 *    the service role because students can only read their own usage rows.
 *  - Notes: only when the student turned "Use my notes" on, read with the student's own
 *    session (RLS) and filtered to their user id.
 *  - Streaming: plain UTF-8 text; a provider failure mid-answer aborts the stream so the
 *    browser shows an error with Retry.
 *  - Cost guard (REQ-2026-12-22-tutor-token-cost-guard, rules in `src/lib/tutor-cost.ts`):
 *    `TUTOR_ENABLED` kill switch, per-minute burst limit (in memory per instance), site-wide
 *    daily token budget (cached ≤ 60 s), daily token budget per user in `ai_usage` feature
 *    `tutor_tokens`, output cap per level and server-side history / notes caps.
 *  - Admin settings (REQ-2026-12-22-tutor-settings-in-admin-panel): `resolveTutorConfig()` in
 *    `src/lib/tutor-settings.server.ts` gives the effective limits (setting > env > default),
 *    global on/off, prompt additions, blocked topics and per-class settings (cached ≤ 60 s).
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { planFromUsage } from "@/lib/plan-usage";
import { noteToPlainText } from "@/lib/note-format";
import { schoolForCode } from "@/lib/nyu-schools";
import {
  TUTOR_GLOBAL_CACHE_MS,
  TUTOR_DISABLED,
  TUTOR_RESTING,
  TUTOR_SLOW_DOWN,
  TUTOR_TOKENS_FEATURE,
  TUTOR_TRAILER_MARK,
  answersLeft,
  createBurstLimiter,
  fitTutorHistory,
  globalBudgetDecision,
  historyChars,
  parseTutorCostConfig,
  tokenReservation,
  tokensToCharge,
  tutorTokenDecision,
  tutorTokenLimitMessage,
  tutorTrailer,
  type ReportedUsage,
  type TutorCostConfig,
} from "@/lib/tutor-cost";
import { resolveTutorConfig, type TutorRuntimeConfig } from "@/lib/tutor-settings.server";
import {
  TUTOR_BLOCKED_TOPIC,
  TUTOR_CLASS_DISABLED,
  TUTOR_NOTES_MAX_CHARS,
  TUTOR_NOT_CONFIGURED,
  TUTOR_USAGE_FEATURE,
  buildTutorSystemPrompt,
  matchBlockedTopic,
  trimNotesExcerpt,
  tutorLimitDecision,
  tutorLimitMessage,
  utcDay,
  validateTutorRequest,
  type TutorErrorCode,
  type TutorLevel,
  type TutorMessage,
  type TutorPlan,
  type TutorRequest,
} from "@/lib/tutor";

type Db = SupabaseClient<Database>;

const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

export function tutorJson(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function tutorError(code: TutorErrorCode, error: string, status: number): Response {
  return tutorJson({ code, error }, status);
}

/* ---------- auth ---------- */

function supabaseFetch(key: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    if (init?.headers) new Headers(init.headers).forEach((v, k) => headers.set(k, v));
    if (
      (key.startsWith("sb_publishable_") || key.startsWith("sb_secret_")) &&
      headers.get("Authorization") === `Bearer ${key}`
    ) {
      headers.delete("Authorization");
    }
    headers.set("apikey", key);
    return fetch(input, { ...init, headers });
  };
}

export type TutorAuth = {
  supabase: Db;
  userId: string;
  meta: Record<string, unknown>;
  /** The verified token's claims (the admin preview passes them to the admin gate). */
  claims: Record<string, unknown>;
};

/**
 * Verifies the Bearer access token the same way `requireSupabaseAuth` does (server functions
 * use that middleware; server routes can't), returning a client that acts as the student.
 */
export async function authenticateTutorRequest(request: Request): Promise<TutorAuth | null> {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) {
    console.error("[tutor] Missing SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY");
    return null;
  }
  const header = request.headers.get("authorization") ?? "";
  if (!header.startsWith("Bearer ")) return null;
  const token = header.slice(7).trim();
  if (!token || token.split(".").length !== 3) return null;
  const supabase = createClient<Database>(url, key, {
    global: { fetch: supabaseFetch(key), headers: { Authorization: `Bearer ${token}` } },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
  try {
    const { data, error } = await supabase.auth.getClaims(token);
    const sub = data?.claims?.sub;
    if (error || !sub) return null;
    const meta = (data.claims["user_metadata"] ?? {}) as Record<string, unknown>;
    return { supabase, userId: sub, meta, claims: data.claims as Record<string, unknown> };
  } catch {
    return null;
  }
}

/* ---------- plan, usage rows and limits ---------- */

async function studentPlan(supabase: Db, userId: string): Promise<TutorPlan> {
  const { data, error } = await supabase.rpc("my_plan");
  if (!error && data) return (data as Record<string, unknown>)["plan"] === "pro" ? "pro" : "free";
  return (await planFromUsage(supabase, userId)).plan;
}

async function adminDb(): Promise<Db> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

/**
 * The cost guard settings from server env only (cheap, no DB): used for the env kill switch
 * before anything else. Everything else uses `resolveTutorConfig()` (admin settings first).
 */
export function tutorCostConfig(): TutorCostConfig {
  return parseTutorCostConfig(process.env);
}

async function usageRow(admin: Db, userId: string, feature: string, day: string) {
  const { data, error } = await admin
    .from("ai_usage")
    .select("count")
    .eq("user_id", userId)
    .eq("feature", feature)
    .eq("day", day)
    .maybeSingle();
  if (error) throw error;
  return data ? { exists: true, count: data.count ?? 0 } : { exists: false, count: 0 };
}

/**
 * Adds `delta` (may be negative; never below 0) to a user's `ai_usage` row for the day, if
 * `allow(current)` agrees. Written with the service role as a compare-and-set: the update only
 * applies when the row still holds the value we read, so parallel requests can't lose updates
 * or both slip past a limit. Returns the value before and after.
 */
export async function addUsage(
  admin: Db,
  input: {
    userId: string;
    feature: string;
    day: string;
    delta: number;
    allow?: (current: number) => boolean;
  },
): Promise<{ applied: boolean; before: number; after: number }> {
  const { userId, feature, day, delta, allow } = input;
  for (let attempt = 0; attempt < 6; attempt++) {
    const current = await usageRow(admin, userId, feature, day);
    if (allow && !allow(current.count)) {
      return { applied: false, before: current.count, after: current.count };
    }
    const next = Math.max(0, Math.round(current.count + delta));
    if (next === current.count) return { applied: true, before: current.count, after: next };
    if (!current.exists) {
      const { error } = await admin
        .from("ai_usage")
        .insert({ user_id: userId, feature, day, count: next });
      if (!error) return { applied: true, before: 0, after: next };
      if (error.code === "23505") continue; // another request created today's row first
      throw error;
    }
    const { data, error } = await admin
      .from("ai_usage")
      .update({ count: next })
      .eq("user_id", userId)
      .eq("feature", feature)
      .eq("day", day)
      .eq("count", current.count)
      .select("count");
    if (error) throw error;
    if (data && data.length > 0) return { applied: true, before: current.count, after: next };
  }
  throw new Error("Usage counter busy");
}

/** Counts one tutor message if today's message limit allows it (`allowed` = it was counted). */
export async function chargeTutorMessage(
  admin: Db,
  userId: string,
  plan: TutorPlan,
  limits: TutorCostConfig["dailyMessages"] = parseTutorCostConfig({}).dailyMessages,
) {
  const r = await addUsage(admin, {
    userId,
    feature: TUTOR_USAGE_FEATURE,
    day: utcDay(),
    delta: 1,
    allow: (c) => tutorLimitDecision(plan, c, limits).allowed,
  });
  // Allowed = this message was counted (the limit check runs on the value before it).
  return { ...tutorLimitDecision(plan, r.after, limits), allowed: r.applied };
}

/** Gives back a message that got no answer at all (the provider failed before any text). */
async function refundTutorMessage(userId: string, day: string) {
  try {
    await addUsage(await adminDb(), { userId, feature: TUTOR_USAGE_FEATURE, day, delta: -1 });
  } catch {
    /* best effort */
  }
}

/**
 * Holds `reservation` tokens from the student's daily token budget, unless fewer than the
 * minimum are left.
 */
export async function reserveTutorTokens(
  admin: Db,
  config: TutorCostConfig,
  input: { userId: string; plan: TutorPlan; day: string; reservation: number },
) {
  const r = await addUsage(admin, {
    userId: input.userId,
    feature: TUTOR_TOKENS_FEATURE,
    day: input.day,
    delta: input.reservation,
    allow: (c) => tutorTokenDecision(config, input.plan, c).allowed,
  });
  return { ...tutorTokenDecision(config, input.plan, r.before), applied: r.applied };
}

/* ---------- site-wide budget ---------- */

/** Every `ai_usage` row of one feature for the day (paged past PostgREST's 1,000-row cap). */
async function usageRowsForDay(admin: Db, feature: string, day: string) {
  const rows: { user_id: string; count: number }[] = [];
  const page = 1000;
  for (let from = 0; from < 200_000; from += page) {
    const { data, error } = await admin
      .from("ai_usage")
      .select("user_id, count")
      .eq("feature", feature)
      .eq("day", day)
      .order("user_id")
      .range(from, from + page - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < page) break;
  }
  return rows;
}

let globalCache: { day: string; total: number; at: number } | null = null;

/** Today's tutor tokens across all users, cached for up to 60 s per server instance. */
async function globalTokensToday(admin: Db, day: string, now = Date.now()) {
  if (globalCache && globalCache.day === day && now - globalCache.at < TUTOR_GLOBAL_CACHE_MS) {
    return globalCache.total;
  }
  const rows = await usageRowsForDay(admin, TUTOR_TOKENS_FEATURE, day);
  const total = rows.reduce((n, r) => n + Math.max(0, r.count ?? 0), 0);
  globalCache = { day, total, at: now };
  return total;
}

/** Keeps this instance's cached site-wide total in step with its own charges. */
function adjustGlobalCache(day: string, delta: number) {
  if (globalCache && globalCache.day === day) {
    globalCache = { ...globalCache, total: Math.max(0, globalCache.total + delta) };
  }
}

/** For tests: forget cached totals and burst windows. */
export function resetTutorCostState() {
  globalCache = null;
  burst.reset();
}

/* ---------- burst limit ---------- */

const burst = createBurstLimiter();

/* ---------- admin usage card ---------- */

export type TutorUsageToday = {
  day: string;
  enabled: boolean;
  totalTokens: number;
  totalMessages: number;
  activeUsers: number;
  top: {
    userId: string;
    name: string | null;
    email: string | null;
    tokens: number;
    messages: number;
  }[];
  globalBudget: number | null;
  globalUsed: number;
  globalRemaining: number | null;
  dailyTokens: { free: number; pro: number };
};

/**
 * Today's tutor usage for the admin Overview. `members` limits the per-user figures to a
 * university admin's own students (null = everyone); the site-wide budget line is always
 * site-wide. Called only from an admin server function, after the admin gate.
 */
export async function tutorUsageToday(
  admin: Db,
  members: Set<string> | null,
): Promise<TutorUsageToday> {
  const config = (await resolveTutorConfig()).cost;
  const day = utcDay();
  const [tokenRows, messageRows] = await Promise.all([
    usageRowsForDay(admin, TUTOR_TOKENS_FEATURE, day),
    usageRowsForDay(admin, TUTOR_USAGE_FEATURE, day),
  ]);
  const globalUsed = tokenRows.reduce((n, r) => n + Math.max(0, r.count ?? 0), 0);
  const inScope = (id: string) => !members || members.has(id);
  const perUser = new Map<string, { tokens: number; messages: number }>();
  for (const r of tokenRows) {
    if (!inScope(r.user_id) || r.count <= 0) continue;
    perUser.set(r.user_id, { tokens: r.count, messages: 0 });
  }
  let totalMessages = 0;
  for (const r of messageRows) {
    if (!inScope(r.user_id) || r.count <= 0) continue;
    totalMessages += r.count;
    const u = perUser.get(r.user_id) ?? { tokens: 0, messages: 0 };
    u.messages = r.count;
    perUser.set(r.user_id, u);
  }
  const ranked = [...perUser.entries()]
    .sort((a, b) => b[1].tokens - a[1].tokens || b[1].messages - a[1].messages)
    .slice(0, 5);
  const ids = ranked.map(([id]) => id);
  const names = new Map<string, string | null>();
  if (ids.length) {
    const { data } = await admin.from("profiles").select("id, full_name").in("id", ids);
    for (const p of data ?? []) names.set(p.id, p.full_name);
  }
  const emails = await Promise.all(
    ids.map(async (id) => {
      try {
        const { data } = await admin.auth.admin.getUserById(id);
        return data?.user?.email ?? null;
      } catch {
        return null;
      }
    }),
  );
  const top = ranked.map(([userId, u], i) => ({
    userId,
    name: names.get(userId) ?? null,
    email: emails[i] ?? null,
    tokens: u.tokens,
    messages: u.messages,
  }));
  return {
    day,
    enabled: config.enabled,
    totalTokens: [...perUser.values()].reduce((n, u) => n + u.tokens, 0),
    totalMessages,
    activeUsers: perUser.size,
    top,
    globalBudget: config.globalDailyTokens,
    globalUsed,
    globalRemaining:
      config.globalDailyTokens === null ? null : Math.max(0, config.globalDailyTokens - globalUsed),
    dailyTokens: { ...config.dailyTokens },
  };
}

/* ---------- subject and notes context ---------- */

type ClassContext = { subject: string; code: string; school: string | null };

async function classContext(
  supabase: Db,
  classId: string,
  meta: Record<string, unknown>,
): Promise<ClassContext | null> {
  const { data, error } = await supabase
    .from("classes")
    .select("subject, code, university_id")
    .eq("id", classId)
    .maybeSingle();
  if (error || !data) return null;
  let school = schoolForCode(data.code ?? "")?.name ?? null;
  if (!school && data.university_id) {
    const { data: uni } = await supabase
      .from("universities")
      .select("name")
      .eq("id", data.university_id)
      .maybeSingle();
    school = uni?.name ?? null;
  }
  const program = typeof meta["nyu_program"] === "string" ? meta["nyu_program"].trim() : "";
  if (program && school) school = `${school} (student's program: ${program})`;
  return { subject: data.subject, code: data.code, school };
}

/** The student's own typed notes and handwriting transcripts for one class, trimmed. */
export async function notesExcerptFor(
  supabase: Db,
  userId: string,
  classId: string,
  maxChars: number = TUTOR_NOTES_MAX_CHARS,
) {
  const [{ data: notes }, { data: pages }] = await Promise.all([
    supabase
      .from("notes")
      .select("content")
      .eq("class_id", classId)
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1),
    supabase
      .from("handwriting_pages")
      .select("transcript")
      .eq("class_id", classId)
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(20),
  ]);
  const typed = noteToPlainText(notes?.[0]?.content ?? "").trim();
  const handwritten = (pages ?? [])
    .map((p) => (p.transcript ?? "").trim())
    .filter(Boolean)
    .join("\n\n");
  const text = [typed, handwritten && `Handwritten notes:\n${handwritten}`]
    .filter(Boolean)
    .join("\n\n");
  return text ? trimNotesExcerpt(text, maxChars) : "";
}

/* ---------- handlers ---------- */

/** The system prompt for a class (or General) with the admin settings applied. */
export function tutorSystemPromptFor(input: {
  runtime: Pick<
    TutorRuntimeConfig,
    "globalInstructions" | "blockedTopics" | "strictness" | "klass"
  >;
  klass: ClassContext | null;
  level: TutorLevel;
  notesExcerpt?: string;
  fallbackSchool?: string | null;
}): string {
  const { runtime, klass } = input;
  return buildTutorSystemPrompt({
    subject: klass?.subject ?? null,
    code: klass?.code ?? null,
    school: klass?.school ?? input.fallbackSchool ?? null,
    level: input.level,
    notesExcerpt: input.notesExcerpt ?? "",
    strictness: runtime.strictness,
    globalInstructions: runtime.globalInstructions,
    blockedTopics: runtime.blockedTopics,
    subjectContext: klass ? (runtime.klass?.subjectContext ?? "") : "",
    classRules: klass ? (runtime.klass?.extraRules ?? "") : "",
  });
}

/** Class subject/code/school for a prompt, read with the service role (admin preview). */
export async function classContextForAdmin(classId: string): Promise<ClassContext | null> {
  return classContext(await adminDb(), classId, {});
}

/**
 * GET: is the tutor on and set up, and what's left today (messages, tokens, and the
 * "answers left" figure the panel shows). `?classId=` also reports whether that class's tutor
 * is turned off.
 */
export async function handleTutorStatus(request: Request): Promise<Response> {
  const auth = await authenticateTutorRequest(request);
  if (!auth) return tutorError("unauthorized", "Sign in to use the tutor.", 401);
  const { isTutorConfigured } = await import("@/lib/ai-gateway.server");
  const configured = isTutorConfigured();
  if (!tutorCostConfig().enabled) return tutorJson({ configured, enabled: false });
  const rawClass = new URL(request.url).searchParams.get("classId");
  const classId = rawClass && /^[0-9a-f-]{36}$/i.test(rawClass) ? rawClass : null;
  const runtime = await resolveTutorConfig({ classId });
  const config = runtime.cost;
  if (!config.enabled) return tutorJson({ configured, enabled: false });
  const classDisabled = runtime.klass?.enabled === false;
  try {
    const plan = await studentPlan(auth.supabase, auth.userId);
    const admin = await adminDb();
    const day = utcDay();
    const [messages, tokens] = await Promise.all([
      usageRow(admin, auth.userId, TUTOR_USAGE_FEATURE, day),
      usageRow(admin, auth.userId, TUTOR_TOKENS_FEATURE, day),
    ]);
    const m = tutorLimitDecision(plan, messages.count, config.dailyMessages);
    const t = tutorTokenDecision(config, plan, tokens.count);
    let resting = false;
    if (config.globalDailyTokens !== null) {
      resting = !globalBudgetDecision(config, await globalTokensToday(admin, day)).allowed;
    }
    return tutorJson({
      configured,
      enabled: true,
      ...(classDisabled ? { classDisabled: true } : {}),
      plan,
      limit: m.limit,
      remaining: m.remaining,
      tokenLimit: t.limit,
      tokensRemaining: t.remaining,
      answersLeft: answersLeft({
        messagesRemaining: m.remaining,
        tokensRemaining: t.remaining,
        tokensUsed: tokens.count,
        messagesUsed: messages.count,
        minTokensLeft: config.minTokensLeft,
      }),
      resting,
    });
  } catch {
    return tutorJson({
      configured,
      enabled: true,
      ...(classDisabled ? { classDisabled: true } : {}),
    });
  }
}

function providerError(err: unknown): { code: TutorErrorCode; error: string; status: number } {
  const text = err instanceof Error ? `${err.message} ${String(err.cause ?? "")}` : String(err);
  const status =
    (err as { statusCode?: number; lastError?: { statusCode?: number } })?.lastError?.statusCode ??
    (err as { statusCode?: number })?.statusCode;
  if (status === 429 || /too many requests|rate limit|quota|resource.?exhausted/i.test(text)) {
    return {
      code: "busy",
      error: "The tutor is busy right now. Please try again in a minute.",
      status: 503,
    };
  }
  return { code: "failed", error: "The tutor couldn't answer. Please try again.", status: 502 };
}

async function readJsonBody(request: Request): Promise<{ ok: true; body: unknown } | Response> {
  try {
    const text = await request.text();
    if (text.length > 200_000) return tutorError("invalid", "Invalid request.", 413);
    return { ok: true, body: JSON.parse(text) };
  } catch {
    return tutorError("invalid", "Invalid request.", 400);
  }
}

/**
 * POST: validates, applies the admin settings (global on/off, class on/off, blocked topics)
 * and the cost guard (kill switch, burst limit, site-wide budget, daily messages, daily
 * tokens), then streams the answer as plain text with the level's output cap.
 */
export async function handleTutorChat(request: Request): Promise<Response> {
  // Env kill switch first: no auth, no DB and no model call while the tutor is off.
  if (!tutorCostConfig().enabled) return tutorError("disabled", TUTOR_DISABLED, 503);

  const auth = await authenticateTutorRequest(request);
  if (!auth) return tutorError("unauthorized", "Sign in to use the tutor.", 401);

  const parsed = await readJsonBody(request);
  if (parsed instanceof Response) return parsed;
  const valid = validateTutorRequest(parsed.body);
  if (!valid.ok) return tutorError(valid.code, valid.error, valid.code === "too_long" ? 413 : 400);
  const req: TutorRequest = valid.value;

  // Admin settings (cached ≤ 60 s): global off, class off and blocked topics never call the model.
  const runtime = await resolveTutorConfig({ classId: req.classId });
  if (!runtime.cost.enabled) return tutorError("disabled", TUTOR_DISABLED, 503);
  if (runtime.klass && !runtime.klass.enabled) {
    return tutorError("class_disabled", TUTOR_CLASS_DISABLED, 403);
  }
  const question = req.messages[req.messages.length - 1]!.content;
  if (matchBlockedTopic(question, runtime.blockedTopics)) {
    return tutorError("blocked", TUTOR_BLOCKED_TOPIC, 422);
  }

  const { resolveTutorModel } = await import("@/lib/ai-gateway.server");
  const model = resolveTutorModel();
  if (!model) return tutorError("not_configured", TUTOR_NOT_CONFIGURED, 503);

  const { supabase, userId, meta } = auth;
  const config = runtime.cost;

  const slot = burst.take(userId, config.perMinute);
  if (!slot.allowed) {
    const res = tutorError("slow_down", TUTOR_SLOW_DOWN, 429);
    res.headers.set("Retry-After", String(Math.ceil(slot.retryAfterMs / 1000)));
    return res;
  }

  let klass: ClassContext | null = null;
  if (req.classId) {
    klass = await classContext(supabase, req.classId, meta);
    if (!klass) return tutorError("invalid", "That class wasn't found.", 404);
  }

  // Input caps: enforced here whatever the client sent.
  const messages = fitTutorHistory(req.messages, config);
  let notesExcerpt = "";
  if (req.useNotes && req.classId) {
    try {
      notesExcerpt = await notesExcerptFor(supabase, userId, req.classId, config.notesMaxChars);
    } catch (err) {
      console.error("[tutor] notes", err instanceof Error ? err.message : err);
    }
  }
  const system = tutorSystemPromptFor({
    runtime,
    klass,
    level: req.level,
    notesExcerpt,
    fallbackSchool:
      typeof meta["nyu_program"] === "string" ? `program: ${meta["nyu_program"]}` : null,
  });
  return streamTutorAnswer({
    request,
    supabase,
    userId,
    config,
    system,
    messages,
    level: req.level,
  });
}

/**
 * Charges the user's daily messages and tokens (and the site-wide budget), then streams the
 * model's answer. Shared by the student chat and the admin preview, so a preview run counts
 * toward the admin's own usage exactly like a student question.
 */
async function streamTutorAnswer(input: {
  request: Request;
  supabase: Db;
  userId: string;
  config: TutorCostConfig;
  system: string;
  messages: TutorMessage[];
  level: TutorLevel;
}): Promise<Response> {
  const { request, supabase, userId, config, system, messages } = input;
  const { resolveTutorModel } = await import("@/lib/ai-gateway.server");
  const model = resolveTutorModel();
  if (!model) return tutorError("not_configured", TUTOR_NOT_CONFIGURED, 503);

  const promptChars = system.length + historyChars(messages);
  const maxOutputTokens = config.maxOutputTokens[input.level];
  const reservation = tokenReservation(promptChars, maxOutputTokens);

  const day = utcDay();
  let admin: Db;
  try {
    admin = await adminDb();
    if (config.globalDailyTokens !== null) {
      const g = globalBudgetDecision(config, await globalTokensToday(admin, day));
      if (!g.allowed) return tutorError("resting", TUTOR_RESTING, 503);
    }
    const plan = await studentPlan(supabase, userId);
    const decision = await chargeTutorMessage(admin, userId, plan, config.dailyMessages);
    if (!decision.allowed) {
      return tutorError("limit", tutorLimitMessage(plan, config.dailyMessages), 429);
    }
    const tokens = await reserveTutorTokens(admin, config, { userId, plan, day, reservation });
    if (!tokens.applied) {
      await refundTutorMessage(userId, day);
      return tutorError("limit", tutorTokenLimitMessage(plan), 429);
    }
    adjustGlobalCache(day, reservation);
  } catch (err) {
    console.error("[tutor] usage", err instanceof Error ? err.message : err);
    return tutorError("failed", "Could not check your AI usage. Please try again.", 500);
  }

  // Corrects the held tokens to what the answer really used. Runs once.
  let settled = false;
  const settle = async (used: number) => {
    if (settled) return;
    settled = true;
    const delta = used - reservation;
    adjustGlobalCache(day, delta);
    try {
      await addUsage(admin, { userId, feature: TUTOR_TOKENS_FEATURE, day, delta });
    } catch (err) {
      // The reservation stays counted: over-counting is the safe direction.
      console.error("[tutor] token settle", err instanceof Error ? err.message : err);
    }
  };

  const { streamText } = await import("ai");
  const result = streamText({
    model,
    system,
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
    maxOutputTokens,
    maxRetries: 1,
    abortSignal: request.signal,
  });

  let outputChars = 0;
  let usage: ReportedUsage = null;
  let finishReason: string | null = null;
  const charge = () => tokensToCharge({ usage, promptChars, outputChars });
  const clean = (t: string) => t.split(TUTOR_TRAILER_MARK).join("");

  // Wait for the first piece so an immediate provider failure becomes a normal error reply.
  const iterator = result.fullStream[Symbol.asyncIterator]();
  const encoder = new TextEncoder();
  let first: string | null = null;
  try {
    for (;;) {
      const next = await iterator.next();
      if (next.done) break;
      const part = next.value;
      if (part.type === "error") throw part.error;
      if (part.type === "finish") {
        usage = part.totalUsage;
        finishReason = part.finishReason;
      }
      if (part.type === "text-delta" && part.text) {
        first = clean(part.text);
        outputChars += first.length;
        break;
      }
    }
  } catch (err) {
    await refundTutorMessage(userId, day);
    if (request.signal.aborted) {
      // Stopped before any text: the prompt was probably sent, so charge only its estimate.
      await settle(tokensToCharge({ usage: null, promptChars, outputChars: 0 }));
      return tutorError("failed", "Stopped.", 499);
    }
    console.error("[tutor] provider", err instanceof Error ? err.message : "error");
    await settle(0); // no text: nothing charged
    const e = providerError(err);
    return tutorError(e.code, e.error, e.status);
  }
  if (first === null) {
    await refundTutorMessage(userId, day);
    await settle(0);
    return tutorError("failed", "The tutor couldn't answer. Please try again.", 502);
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(first!));
    },
    async pull(controller) {
      try {
        for (;;) {
          const next = await iterator.next();
          if (next.done) {
            await settle(charge());
            if (finishReason === "length") {
              controller.enqueue(encoder.encode(tutorTrailer({ capped: true })));
            }
            controller.close();
            return;
          }
          const part = next.value;
          if (part.type === "error") throw part.error;
          if (part.type === "finish") {
            usage = part.totalUsage;
            finishReason = part.finishReason;
          }
          if (part.type === "text-delta" && part.text) {
            const text = clean(part.text);
            outputChars += text.length;
            controller.enqueue(encoder.encode(text));
            return;
          }
        }
      } catch (err) {
        if (!request.signal.aborted) {
          console.error("[tutor] stream", err instanceof Error ? err.message : "error");
        }
        await settle(charge());
        controller.error(err);
      }
    },
    async cancel() {
      // Stopped by the student: charge the prompt + what was streamed so far (estimated).
      await settle(charge());
      await iterator.return?.();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}

/* ---------- admin preview ---------- */

/** What the admin preview runs: a class (or General), a level and one test question. */
export type TutorPreviewInput = {
  classId: string | null;
  level: TutorLevel;
  question: string;
};

/**
 * The exact prompt a student would get for this class, level and question (without their
 * own notes), plus whether the question or the class would be refused before any model call.
 * Uses fresh settings so a save shows at once.
 */
export async function buildTutorPreview(input: TutorPreviewInput) {
  const runtime = await resolveTutorConfig({ classId: input.classId, fresh: true });
  let klass: ClassContext | null = null;
  if (input.classId) {
    klass = await classContextForAdmin(input.classId);
    if (!klass) throw new Error("Class not found.");
  }
  const system = tutorSystemPromptFor({ runtime, klass, level: input.level });
  const blockedTopic = input.question.trim()
    ? matchBlockedTopic(input.question, runtime.blockedTopics)
    : null;
  return {
    runtime,
    klass,
    system,
    maxOutputTokens: runtime.cost.maxOutputTokens[input.level],
    enabled: runtime.cost.enabled,
    classEnabled: runtime.klass?.enabled !== false,
    blockedTopic,
  };
}

/**
 * POST `/api/admin/tutor-preview`: an admin (through the admin gate) runs a test question with
 * the current settings. Refusals (tutor off, class off, blocked topic) come back exactly as a
 * student would get them; otherwise the answer streams and counts toward the admin's usage.
 */
export async function handleTutorPreview(request: Request): Promise<Response> {
  const auth = await authenticateTutorRequest(request);
  if (!auth) return tutorError("unauthorized", "Sign in to use the tutor.", 401);
  let scope: { universityId: string | null };
  try {
    const gate = await import("@/lib/admin-gate.server");
    scope = await gate.adminScope({
      supabase: auth.supabase,
      userId: auth.userId,
      claims: auth.claims as never,
    });
  } catch (err) {
    return tutorError("unauthorized", err instanceof Error ? err.message : "Admins only.", 403);
  }
  const parsed = await readJsonBody(request);
  if (parsed instanceof Response) return parsed;
  const { TutorPreviewRequestSchema } = await import("@/lib/tutor-settings");
  const body = TutorPreviewRequestSchema.safeParse(parsed.body);
  if (!body.success) return tutorError("invalid", "Invalid request.", 400);
  const input = body.data;
  if (input.classId && scope.universityId) {
    const { data } = await (
      await adminDb()
    )
      .from("classes")
      .select("university_id")
      .eq("id", input.classId)
      .maybeSingle();
    if (data?.university_id && data.university_id !== scope.universityId) {
      return tutorError("invalid", "This class belongs to another university.", 403);
    }
  }
  if (!tutorCostConfig().enabled) return tutorError("disabled", TUTOR_DISABLED, 503);
  let preview: Awaited<ReturnType<typeof buildTutorPreview>>;
  try {
    preview = await buildTutorPreview(input);
  } catch {
    return tutorError("invalid", "That class wasn't found.", 404);
  }
  if (!preview.enabled) return tutorError("disabled", TUTOR_DISABLED, 503);
  if (!preview.classEnabled) return tutorError("class_disabled", TUTOR_CLASS_DISABLED, 403);
  if (preview.blockedTopic) return tutorError("blocked", TUTOR_BLOCKED_TOPIC, 422);
  return streamTutorAnswer({
    request,
    supabase: auth.supabase,
    userId: auth.userId,
    config: preview.runtime.cost,
    system: preview.system,
    messages: [{ role: "user", content: input.question.trim() }],
    level: input.level,
  });
}
