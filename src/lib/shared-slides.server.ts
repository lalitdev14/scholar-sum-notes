// Server only: shared class slides (service role). Called from shared-slides.functions.ts after
// the caller's enrolment or admin scope has been checked.
import { randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { slideStorageFiles } from "@/lib/slide-copy-path";
import { sha256Hex } from "@/lib/slide-hash";
import {
  SHARED_BUCKET,
  SHARED_SLIDE_MAX_BYTES,
  headerMatchesType,
  isSharedSlidePath,
  sharedSlidePath,
  uploadLimitDecision,
  type SlideContentType,
} from "@/lib/shared-slides";
import {
  closestDeck,
  decideContent,
  isLowText,
  parseFingerprint,
  type TextFingerprint,
} from "@/lib/slide-similarity";

/** A deck already shared in the class that blocks or warns about a new share. */
export type DuplicateMatch = { id: string; title: string; createdAt: string; percent: number };

export type DuplicateCheck =
  | { kind: "exact"; match: DuplicateMatch }
  | { kind: "content_block"; match: DuplicateMatch }
  | { kind: "content_warn"; match: DuplicateMatch }
  | { kind: "ok"; lowText: boolean };

/** Throws unless the class exists and isn't in Recently deleted. */
export async function assertActiveClass(classId: string) {
  const { data, error } = await supabaseAdmin
    .from("classes")
    .select("id, university_id, code, subject")
    .eq("id", classId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("This class doesn't exist any more.");
  return data;
}

/** True when the user is enrolled in the class. */
export async function isEnrolled(userId: string, classId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("enrollments")
    .select("class_id")
    .eq("class_id", classId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return !!data;
}

export const NOT_ENROLLED_MESSAGE = "Join this class to share slides with it.";

/** Enforces the 10-a-day limit for students (admins are exempt). */
export async function assertUploadAllowed(userId: string, isAdmin: boolean) {
  if (isAdmin) return;
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count, error } = await supabaseAdmin
    .from("class_shared_slides")
    .select("id", { count: "exact", head: true })
    .eq("uploaded_by", userId)
    .gte("created_at", since);
  if (error) throw new Error(error.message);
  const decision = uploadLimitDecision({ isAdmin, recentUploads: count ?? 0 });
  if (!decision.allowed) throw new Error(decision.message);
}

/** Exact (same SHA-256) and content (fingerprint) duplicates among the class's shared decks. */
export async function checkDuplicates(
  classId: string,
  sha256: string,
  fingerprint: TextFingerprint | null,
): Promise<DuplicateCheck> {
  const { data, error } = await supabaseAdmin
    .from("class_shared_slides")
    .select("id, title, created_at, content_sha256, text_fingerprint")
    .eq("class_id", classId);
  if (error) throw new Error(error.message);
  const decks = data ?? [];
  const exact = decks.find((d) => d.content_sha256 === sha256);
  if (exact)
    return {
      kind: "exact",
      match: { id: exact.id, title: exact.title, createdAt: exact.created_at, percent: 100 },
    };
  if (isLowText(fingerprint)) return { kind: "ok", lowText: true };
  const best = closestDeck(fingerprint, decks, (d) => parseFingerprint(d.text_fingerprint));
  if (best) {
    const decision = decideContent(best.percent);
    const match = {
      id: best.deck.id,
      title: best.deck.title,
      createdAt: best.deck.created_at,
      percent: best.percent,
    };
    if (decision === "block") return { kind: "content_block", match };
    if (decision === "warn") return { kind: "content_warn", match };
  }
  return { kind: "ok", lowText: false };
}

/** A one-off signed upload slot under `shared/<classId>/`. */
export async function issueUploadSlot(classId: string, contentType: SlideContentType) {
  const path = sharedSlidePath(classId, randomUUID(), contentType);
  const { data, error } = await supabaseAdmin.storage
    .from(SHARED_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) throw new Error(error?.message ?? "Could not prepare the upload.");
  return { path: data.path ?? path, token: data.token };
}

async function removeFiles(path: string) {
  const { error } = await supabaseAdmin.storage.from(SHARED_BUCKET).remove(slideStorageFiles(path));
  if (error) console.error("[shared-slides] could not remove", path, error.message);
}

export type FinishInput = {
  classId: string;
  path: string;
  sha256: string;
  contentType: SlideContentType;
  fileName: string;
  title: string;
  lectureDate: string | null;
  fingerprint: TextFingerprint | null;
  pageCount: number | null;
  acknowledgeSimilar: boolean;
};

export type FinishResult =
  { kind: "shared"; id: string; lowText: boolean } | Exclude<DuplicateCheck, { kind: "ok" }>;

/**
 * Verifies the uploaded file (it exists, is the claimed type, at most 50 MB, and hashes to the
 * claimed SHA-256), re-checks duplicates and inserts the row. The unique (class_id,
 * content_sha256) constraint settles two uploads of the same file racing each other. On any
 * refusal the stored file is removed.
 */
export async function finishUpload(
  input: FinishInput,
  uploader: { userId: string; isAdmin: boolean },
): Promise<FinishResult> {
  if (!isSharedSlidePath(input.path, input.classId, input.contentType))
    throw new Error("That upload doesn't belong to this class.");
  const { data: existing } = await supabaseAdmin
    .from("class_shared_slides")
    .select("id")
    .eq("file_path", input.path)
    .maybeSingle();
  if (existing) throw new Error("These slides were already saved.");

  let keep = false;
  try {
    const { data: blob, error } = await supabaseAdmin.storage
      .from(SHARED_BUCKET)
      .download(input.path);
    if (error || !blob) throw new Error("The upload didn't arrive. Please try again.");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > SHARED_SLIDE_MAX_BYTES)
      throw new Error("Slides can be up to 50 MB.");
    if (!headerMatchesType(bytes.slice(0, 4), input.contentType))
      throw new Error("Choose a PDF or PowerPoint (.pptx) file.");
    const actual = await sha256Hex(bytes);
    if (actual !== input.sha256)
      throw new Error("The uploaded file doesn't match the checked file. Please try again.");

    await assertUploadAllowed(uploader.userId, uploader.isAdmin);
    const check = await checkDuplicates(input.classId, actual, input.fingerprint);
    if (check.kind === "exact" || check.kind === "content_block") return check;
    if (check.kind === "content_warn" && !input.acknowledgeSimilar) return check;

    const lowText = isLowText(input.fingerprint);
    const { data: row, error: insertError } = await supabaseAdmin
      .from("class_shared_slides")
      .insert({
        class_id: input.classId,
        uploaded_by: uploader.userId,
        uploader_is_admin: uploader.isAdmin,
        title: input.title,
        lecture_date: input.lectureDate,
        file_path: input.path,
        file_name: input.fileName,
        content_type: input.contentType,
        size_bytes: bytes.byteLength,
        content_sha256: actual,
        text_fingerprint: lowText ? null : (input.fingerprint as never),
        word_count: input.fingerprint?.words ?? 0,
        page_count: input.pageCount,
      })
      .select("id")
      .single();
    if (insertError) {
      // Someone shared the same file a moment earlier.
      if (insertError.code === "23505") {
        const again = await checkDuplicates(input.classId, actual, null);
        if (again.kind === "exact") return again;
      }
      throw new Error(insertError.message);
    }
    keep = true;
    return { kind: "shared", id: row.id, lowText };
  } finally {
    if (!keep) await removeFiles(input.path);
  }
}

/** Short-lived download link for a shared deck. */
export async function signedDownloadUrl(path: string) {
  const { data, error } = await supabaseAdmin.storage
    .from(SHARED_BUCKET)
    .createSignedUrl(path, 10 * 60);
  if (error || !data) throw new Error(error?.message ?? "Could not open the slides.");
  return data.signedUrl;
}

/** Removes a shared deck's storage files and row (its reports go with it). */
export async function deleteSharedDeck(id: string) {
  const { data, error } = await supabaseAdmin
    .from("class_shared_slides")
    .select("id, file_path")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return;
  const { error: storageError } = await supabaseAdmin.storage
    .from(SHARED_BUCKET)
    .remove(slideStorageFiles(data.file_path));
  if (storageError) throw new Error(storageError.message);
  const { error: rowError } = await supabaseAdmin.from("class_shared_slides").delete().eq("id", id);
  if (rowError) throw new Error(rowError.message);
}

export async function loadDeck(id: string) {
  const { data, error } = await supabaseAdmin
    .from("class_shared_slides")
    .select("id, class_id, uploaded_by, uploader_is_admin, title, file_path, content_type")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("These slides are no longer shared.");
  return data;
}

export { supabaseAdmin };
