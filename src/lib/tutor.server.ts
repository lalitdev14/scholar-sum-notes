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
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { planFromUsage } from "@/lib/plan-usage";
import { noteToPlainText } from "@/lib/note-format";
import { schoolForCode } from "@/lib/nyu-schools";
import {
  TUTOR_NOT_CONFIGURED,
  TUTOR_USAGE_FEATURE,
  buildTutorSystemPrompt,
  trimNotesExcerpt,
  tutorLimitDecision,
  tutorLimitMessage,
  utcDay,
  validateTutorRequest,
  type TutorErrorCode,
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
    return { supabase, userId: sub, meta };
  } catch {
    return null;
  }
}

/* ---------- plan and daily limit ---------- */

async function studentPlan(supabase: Db, userId: string): Promise<TutorPlan> {
  const { data, error } = await supabase.rpc("my_plan");
  if (!error && data) return (data as Record<string, unknown>)["plan"] === "pro" ? "pro" : "free";
  return (await planFromUsage(supabase, userId)).plan;
}

async function adminDb(): Promise<Db> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

async function usedToday(admin: Db, userId: string, day: string) {
  const { data, error } = await admin
    .from("ai_usage")
    .select("count")
    .eq("user_id", userId)
    .eq("feature", TUTOR_USAGE_FEATURE)
    .eq("day", day)
    .maybeSingle();
  if (error) throw error;
  return data ? { exists: true, count: data.count ?? 0 } : { exists: false, count: 0 };
}

/**
 * Counts one tutor message if today's limit allows it. The update only succeeds when the row
 * still has the count we read, so two messages sent at once can't both slip past the limit.
 */
export async function chargeTutorMessage(admin: Db, userId: string, plan: TutorPlan) {
  const day = utcDay();
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await usedToday(admin, userId, day);
    const decision = tutorLimitDecision(plan, current.count);
    if (!decision.allowed) return decision;
    if (!current.exists) {
      const { error } = await admin
        .from("ai_usage")
        .insert({ user_id: userId, feature: TUTOR_USAGE_FEATURE, day, count: 1 });
      if (!error) return tutorLimitDecision(plan, 1);
      if (error.code === "23505") continue; // another message created today's row first
      throw error;
    }
    const { data, error } = await admin
      .from("ai_usage")
      .update({ count: current.count + 1 })
      .eq("user_id", userId)
      .eq("feature", TUTOR_USAGE_FEATURE)
      .eq("day", day)
      .eq("count", current.count)
      .select("count");
    if (error) throw error;
    if (data && data.length > 0) return tutorLimitDecision(plan, current.count + 1);
  }
  throw new Error("Usage counter busy");
}

/** Gives back a message that got no answer at all (the provider failed before any text). */
async function refundTutorMessage(userId: string) {
  try {
    const admin = await adminDb();
    const day = utcDay();
    const current = await usedToday(admin, userId, day);
    if (current.count < 1) return;
    await admin
      .from("ai_usage")
      .update({ count: current.count - 1 })
      .eq("user_id", userId)
      .eq("feature", TUTOR_USAGE_FEATURE)
      .eq("day", day)
      .eq("count", current.count);
  } catch {
    /* best effort */
  }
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
export async function notesExcerptFor(supabase: Db, userId: string, classId: string) {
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
  return text ? trimNotesExcerpt(text) : "";
}

/* ---------- handlers ---------- */

/** GET: is the tutor set up, and how many messages are left today. */
export async function handleTutorStatus(request: Request): Promise<Response> {
  const auth = await authenticateTutorRequest(request);
  if (!auth) return tutorError("unauthorized", "Sign in to use the tutor.", 401);
  const { isTutorConfigured } = await import("@/lib/ai-gateway.server");
  const configured = isTutorConfigured();
  try {
    const plan = await studentPlan(auth.supabase, auth.userId);
    const used = await usedToday(await adminDb(), auth.userId, utcDay());
    const d = tutorLimitDecision(plan, used.count);
    return tutorJson({ configured, plan, limit: d.limit, remaining: d.remaining });
  } catch {
    return tutorJson({ configured });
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

/** POST: validates, checks the limit, then streams the tutor's answer as plain text. */
export async function handleTutorChat(request: Request): Promise<Response> {
  const auth = await authenticateTutorRequest(request);
  if (!auth) return tutorError("unauthorized", "Sign in to use the tutor.", 401);

  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > 200_000) return tutorError("invalid", "Invalid request.", 413);
    body = JSON.parse(text);
  } catch {
    return tutorError("invalid", "Invalid request.", 400);
  }
  const valid = validateTutorRequest(body);
  if (!valid.ok) return tutorError(valid.code, valid.error, valid.code === "too_long" ? 413 : 400);
  const req: TutorRequest = valid.value;

  const { resolveTutorModel } = await import("@/lib/ai-gateway.server");
  const model = resolveTutorModel();
  if (!model) return tutorError("not_configured", TUTOR_NOT_CONFIGURED, 503);

  const { supabase, userId, meta } = auth;
  let klass: ClassContext | null = null;
  if (req.classId) {
    klass = await classContext(supabase, req.classId, meta);
    if (!klass) return tutorError("invalid", "That class wasn't found.", 404);
  }

  try {
    const plan = await studentPlan(supabase, userId);
    const decision = await chargeTutorMessage(await adminDb(), userId, plan);
    if (!decision.allowed) return tutorError("limit", tutorLimitMessage(plan), 429);
  } catch (err) {
    console.error("[tutor] usage", err instanceof Error ? err.message : err);
    return tutorError("failed", "Could not check your AI usage. Please try again.", 500);
  }

  let notesExcerpt = "";
  if (req.useNotes && req.classId) {
    try {
      notesExcerpt = await notesExcerptFor(supabase, userId, req.classId);
    } catch (err) {
      console.error("[tutor] notes", err instanceof Error ? err.message : err);
    }
  }

  const system = buildTutorSystemPrompt({
    subject: klass?.subject ?? null,
    code: klass?.code ?? null,
    school:
      klass?.school ??
      (typeof meta["nyu_program"] === "string" ? `program: ${meta["nyu_program"]}` : null),
    level: req.level,
    notesExcerpt,
  });

  const { streamText } = await import("ai");
  const result = streamText({
    model,
    system,
    messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
    maxRetries: 1,
    abortSignal: request.signal,
  });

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
      if (part.type === "text-delta" && part.text) {
        first = part.text;
        break;
      }
    }
  } catch (err) {
    console.error("[tutor] provider", err instanceof Error ? err.message : "error");
    await refundTutorMessage(userId);
    const e = providerError(err);
    return tutorError(e.code, e.error, e.status);
  }
  if (first === null) {
    await refundTutorMessage(userId);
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
            controller.close();
            return;
          }
          const part = next.value;
          if (part.type === "error") throw part.error;
          if (part.type === "text-delta" && part.text) {
            controller.enqueue(encoder.encode(part.text));
            return;
          }
        }
      } catch (err) {
        if (!request.signal.aborted) {
          console.error("[tutor] stream", err instanceof Error ? err.message : "error");
        }
        controller.error(err);
      }
    },
    async cancel() {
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
