/**
 * Server functions for shared class slides (REQ-2026-12-22-shared-class-slides-with-duplicate-check).
 *
 * Students: list (through row-level security), start / finish a share (enrolled only, 10 a day),
 * open (signed URL), delete their own share, report. Admins (behind the admin gate, classes in
 * their scope): list with uploader identity and reports, share (no daily limit), open, delete
 * (audit-logged) and dismiss reports.
 *
 * The share is two calls: `start…` checks access, the limit and duplicates, and issues a signed
 * upload slot under `shared/<classId>/`; the browser uploads the file there; `finish…` verifies
 * the stored file's SHA-256, re-checks duplicates and saves the row. Server-only modules are
 * loaded inside the handlers so they never reach the browser bundle.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { GateOptions } from "@/lib/admin-security";
import {
  PDF_TYPE,
  PPTX_TYPE,
  SHARED_SLIDE_MAX_BYTES,
  SHARED_TITLE_MAX,
  sharedByLabel,
} from "@/lib/shared-slides";
import { parseFingerprint } from "@/lib/slide-similarity";

const server = () => import("@/lib/shared-slides.server");

async function adminScope(context: unknown, options: GateOptions = {}) {
  const gate = await import("@/lib/admin-gate.server");
  return gate.adminScope(context as never, options);
}

function canManageClass(adminUniversityId: string | null, classUniversityId: string | null) {
  return !adminUniversityId || !classUniversityId || classUniversityId === adminUniversityId;
}

type Ctx = { userId: string; supabase: import("@supabase/supabase-js").SupabaseClient };

const uuid = z.string().uuid();
const sha256 = z.string().regex(/^[0-9a-f]{64}$/, "Invalid file hash");
const contentType = z.enum([PDF_TYPE, PPTX_TYPE]);
const fingerprint = z
  .unknown()
  .transform((v) => (v == null ? null : parseFingerprint(v)))
  .nullable();

const StartInput = z.object({
  classId: uuid,
  sha256,
  sizeBytes: z.number().int().positive().max(SHARED_SLIDE_MAX_BYTES, "Slides can be up to 50 MB."),
  contentType,
  fingerprint,
  acknowledgeSimilar: z.boolean().default(false),
});

const FinishInput = z.object({
  classId: uuid,
  path: z.string().min(1).max(300),
  sha256,
  contentType,
  fileName: z.string().trim().min(1).max(255),
  title: z.string().trim().min(1, "Add a title.").max(SHARED_TITLE_MAX),
  lectureDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .default(null),
  fingerprint,
  pageCount: z.number().int().min(0).max(100000).nullable().default(null),
  acknowledgeSimilar: z.boolean().default(false),
});

type StartData = z.infer<typeof StartInput>;

/** Shared by the student and admin start functions once access is settled. */
async function startShare(data: StartData, uploader: { userId: string; isAdmin: boolean }) {
  const s = await server();
  await s.assertUploadAllowed(uploader.userId, uploader.isAdmin);
  const check = await s.checkDuplicates(data.classId, data.sha256, data.fingerprint);
  if (check.kind === "exact" || check.kind === "content_block") return check;
  if (check.kind === "content_warn" && !data.acknowledgeSimilar) return check;
  const slot = await s.issueUploadSlot(data.classId, data.contentType);
  return { kind: "ready" as const, ...slot, lowText: check.kind === "ok" && check.lowText };
}

/* ------------------------------------------------------------------ students */

/** The class's shared decks, read with the student's own session (row-level security). */
export const listSharedSlides = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ classId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as unknown as Ctx;
    const { data: rows, error } = await supabase
      .from("class_shared_slides")
      .select(
        "id, title, lecture_date, file_path, file_name, content_type, size_bytes, page_count, uploader_is_admin, created_at",
      )
      .eq("class_id", data.classId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    const decks = (rows ?? []) as {
      id: string;
      title: string;
      lecture_date: string | null;
      file_path: string;
      file_name: string;
      content_type: string;
      size_bytes: number;
      page_count: number | null;
      uploader_is_admin: boolean;
      created_at: string;
    }[];
    // Which of them the student shared (they may delete those). Who shared the others stays hidden.
    let mine = new Set<string>();
    if (decks.length) {
      const { supabaseAdmin } = await server();
      const { data: own } = await supabaseAdmin
        .from("class_shared_slides")
        .select("id")
        .eq("uploaded_by", userId)
        .in(
          "id",
          decks.map((d) => d.id),
        );
      mine = new Set((own ?? []).map((r) => r.id));
    }
    return decks.map((d) => ({
      ...d,
      mine: mine.has(d.id),
      sharedBy: mine.has(d.id) ? "Shared by you" : sharedByLabel(d.uploader_is_admin),
    }));
  });

async function assertCanShare(userId: string, classId: string) {
  const s = await server();
  await s.assertActiveClass(classId);
  if (!(await s.isEnrolled(userId, classId))) throw new Error(s.NOT_ENROLLED_MESSAGE);
}

export const startSharedSlideUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => StartInput.parse(input))
  .handler(async ({ data, context }) => {
    const { userId } = context as unknown as Ctx;
    await assertCanShare(userId, data.classId);
    return startShare(data, { userId, isAdmin: false });
  });

export const finishSharedSlideUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => FinishInput.parse(input))
  .handler(async ({ data, context }) => {
    const { userId } = context as unknown as Ctx;
    await assertCanShare(userId, data.classId);
    const s = await server();
    return s.finishUpload(data, { userId, isAdmin: false });
  });

/** A short-lived link to a shared deck, for students who can see it (row-level security). */
export const sharedSlideUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context as unknown as Ctx;
    const { data: row, error } = await supabase
      .from("class_shared_slides")
      .select("id, file_path")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("These slides are no longer shared.");
    const s = await server();
    return { url: await s.signedDownloadUrl((row as { file_path: string }).file_path) };
  });

/** The uploader removes their own shared deck (file and row). */
export const deleteMySharedSlide = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { userId } = context as unknown as Ctx;
    const s = await server();
    const deck = await s.loadDeck(data.id);
    if (deck.uploaded_by !== userId)
      throw new Error("Only the person who shared these slides (or an admin) can remove them.");
    await s.deleteSharedDeck(deck.id);
    return { ok: true };
  });

/** Report a shared deck; saved with the student's own session (row-level security). */
export const reportSharedSlide = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: uuid,
        classId: uuid,
        reason: z.enum(["wrong_class", "inappropriate", "copyright"]),
        details: z.string().trim().max(500).default(""),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as unknown as Ctx;
    const { error } = await supabase.from("class_shared_slide_reports").insert({
      slide_id: data.id,
      class_id: data.classId,
      reported_by: userId,
      reason: data.reason,
      details: data.details,
    });
    if (error) {
      if (error.code === "23505") return { ok: true, already: true };
      throw new Error("Couldn't send the report. You can report slides of your own classes.");
    }
    return { ok: true, already: false };
  });

/* ------------------------------------------------------------------ admins */

async function scopedClass(context: unknown, classId: string) {
  const scope = await adminScope(context);
  const s = await server();
  const klass = await s.assertActiveClass(classId);
  if (!canManageClass(scope.universityId, klass.university_id))
    throw new Error("This class belongs to another university.");
  return { scope, klass, s };
}

/** Classes in scope with their shared decks, uploader identity and reports. */
export const adminListSharedSlides = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const scope = await adminScope(context);
    const { supabaseAdmin, universityId } = scope;
    let classQuery = supabaseAdmin
      .from("classes")
      .select("id, subject, code, term, university_id")
      .is("deleted_at", null)
      .order("subject");
    if (universityId)
      classQuery = classQuery.or(`university_id.eq.${universityId},university_id.is.null`);
    const { data: classes, error } = await classQuery;
    if (error) throw new Error(error.message);
    const classIds = new Set((classes ?? []).map((c) => c.id));

    const { data: deckRows, error: deckError } = await supabaseAdmin
      .from("class_shared_slides")
      .select(
        "id, class_id, uploaded_by, uploader_is_admin, title, lecture_date, file_name, content_type, size_bytes, page_count, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(1000);
    if (deckError) throw new Error(deckError.message);
    const decks = (deckRows ?? []).filter((d) => classIds.has(d.class_id));

    const ids = decks.map((d) => d.id);
    const { data: reportRows, error: reportError } = ids.length
      ? await supabaseAdmin
          .from("class_shared_slide_reports")
          .select("id, slide_id, reason, details, status, created_at")
          .in("slide_id", ids)
          .order("created_at", { ascending: false })
      : { data: [], error: null };
    if (reportError) throw new Error(reportError.message);

    const uploaderIds = [...new Set(decks.map((d) => d.uploaded_by).filter(Boolean))] as string[];
    const { data: profiles } = uploaderIds.length
      ? await supabaseAdmin.from("profiles").select("id, full_name").in("id", uploaderIds)
      : { data: [] };
    const names = new Map((profiles ?? []).map((p) => [p.id, p.full_name as string | null]));
    const emails = new Map<string, string>();
    await Promise.all(
      uploaderIds.map(async (id) => {
        const { data: u } = await supabaseAdmin.auth.admin.getUserById(id);
        if (u?.user?.email) emails.set(id, u.user.email);
      }),
    );

    const classById = new Map((classes ?? []).map((c) => [c.id, c]));
    return {
      classes: (classes ?? []).map((c) => ({
        id: c.id,
        label: `${c.code} · ${c.subject}`,
        term: c.term,
      })),
      decks: decks.map((d) => ({
        id: d.id,
        classId: d.class_id,
        classLabel: classById.get(d.class_id)
          ? `${classById.get(d.class_id)!.code} · ${classById.get(d.class_id)!.subject}`
          : d.class_id,
        title: d.title,
        lectureDate: d.lecture_date,
        fileName: d.file_name,
        contentType: d.content_type,
        sizeBytes: d.size_bytes,
        pageCount: d.page_count,
        createdAt: d.created_at,
        uploaderIsAdmin: d.uploader_is_admin,
        uploaderName: d.uploaded_by ? (names.get(d.uploaded_by) ?? null) : null,
        uploaderEmail: d.uploaded_by ? (emails.get(d.uploaded_by) ?? null) : null,
        reports: (reportRows ?? [])
          .filter((r) => r.slide_id === d.id)
          .map((r) => ({
            id: r.id,
            reason: r.reason,
            details: r.details,
            status: r.status,
            createdAt: r.created_at,
          })),
      })),
    };
  });

export const adminStartSharedSlideUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => StartInput.parse(input))
  .handler(async ({ data, context }) => {
    await scopedClass(context, data.classId);
    return startShare(data, { userId: (context as unknown as Ctx).userId, isAdmin: true });
  });

export const adminFinishSharedSlideUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => FinishInput.parse(input))
  .handler(async ({ data, context }) => {
    const { scope, klass, s } = await scopedClass(context, data.classId);
    const result = await s.finishUpload(data, {
      userId: (context as unknown as Ctx).userId,
      isAdmin: true,
    });
    if (result.kind === "shared")
      await scope.audit("shared_slides.upload", `${klass.code} ${klass.subject}`, {
        slide_id: result.id,
        title: data.title,
      });
    return result;
  });

async function scopedDeck(context: unknown, id: string) {
  const s = await server();
  const deck = await s.loadDeck(id);
  const { scope, klass } = await scopedClass(context, deck.class_id);
  return { scope, klass, deck, s };
}

export const adminSharedSlideUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { deck, s } = await scopedDeck(context, data.id);
    return { url: await s.signedDownloadUrl(deck.file_path) };
  });

export const adminDeleteSharedSlide = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { scope, klass, deck, s } = await scopedDeck(context, data.id);
    await s.deleteSharedDeck(deck.id);
    await scope.audit("shared_slides.delete", `${klass.code} ${klass.subject}`, {
      slide_id: deck.id,
      title: deck.title,
    });
    return { ok: true };
  });

/** Marks a deck's open reports as dismissed (the deck stays shared). */
export const adminDismissSharedSlideReports = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { scope, klass, deck } = await scopedDeck(context, data.id);
    const { data: rows, error } = await scope.supabaseAdmin
      .from("class_shared_slide_reports")
      .update({
        status: "dismissed",
        resolved_by: (context as unknown as Ctx).userId,
        resolved_at: new Date().toISOString(),
      })
      .eq("slide_id", deck.id)
      .eq("status", "open")
      .select("id");
    if (error) throw new Error(error.message);
    await scope.audit("shared_slides.dismiss_reports", `${klass.code} ${klass.subject}`, {
      slide_id: deck.id,
      title: deck.title,
      reports: rows?.length ?? 0,
    });
    return { dismissed: rows?.length ?? 0 };
  });
