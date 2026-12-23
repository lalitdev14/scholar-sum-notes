/**
 * Sends queued writes to Supabase with the same RLS-protected calls and storage paths the app
 * uses online. Every handler is safe to run twice (a retry after a lost answer): ids and paths
 * are chosen on the device, and "already exists" counts as done.
 */
import { supabase } from "@/integrations/supabase/client";
import { summarizeMyNotes } from "@/lib/notes.functions";
import { PRO_REQUIRED } from "@/lib/plan-constants";
import { sendReview } from "@/lib/study-cards";
import { noteIdFor } from "@/lib/note-id";
import { resolveNoteSync } from "./conflict";
import { isAlreadyExists } from "./outbox";
import type { KV } from "./store";
import type { Handlers, Op, OpResult } from "./types";

export type StoredFile = {
  blob: Blob;
  name: string;
  type: string;
  savedAt: number;
  pending?: boolean;
};

const NOTE_COLUMNS = "id, content, updated_at";

async function syncNote(op: Op<"note">, userId: string, attempt = 0): Promise<OpResult> {
  const p = op.payload;
  const { data: server, error } = await supabase
    .from("notes")
    .select(NOTE_COLUMNS)
    .eq("class_id", p.classId)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;

  const plan = resolveNoteSync(
    {
      content: p.content,
      baseUpdatedAt: p.baseUpdatedAt,
      baseContent: p.baseContent,
      sent: p.sent,
    },
    server,
  );

  if (plan.action === "none" && server) {
    return { note: { id: server.id, content: server.content, updatedAt: server.updated_at } };
  }
  if (plan.action === "insert") {
    // The id every first save of this class uses, so two of them can't make two notes. (If it
    // is taken by a row this student can't see, fall back to the op's own id.)
    const id = attempt < 2 ? await noteIdFor(userId, p.classId) : p.newNoteId;
    const { data: row, error: insertError } = await supabase
      .from("notes")
      .insert({ id, class_id: p.classId, user_id: userId, content: plan.content })
      .select(NOTE_COLUMNS)
      .single();
    if (insertError) {
      // Created by an earlier attempt whose answer was lost: compare again.
      if (isAlreadyExists(insertError) && attempt < 3) return syncNote(op, userId, attempt + 1);
      throw insertError;
    }
    return { note: { id: row.id, content: row.content, updatedAt: row.updated_at } };
  }
  // Only over the copy just compared with: another save may have come in between.
  const { data: rows, error: updateError } = await supabase
    .from("notes")
    .update({ content: plan.content })
    .eq("id", server!.id)
    .eq("user_id", userId)
    .eq("updated_at", server!.updated_at)
    .select(NOTE_COLUMNS);
  if (updateError) throw updateError;
  const row = rows[0];
  if (!row) {
    if (attempt < 5) return syncNote(op, userId, attempt + 1);
    throw new Error("The notes kept changing on the server.");
  }
  return { note: { id: row.id, content: row.content, updatedAt: row.updated_at } };
}

async function uploadOnce(bucket: string, path: string, blob: Blob, contentType: string) {
  const { error } = await supabase.storage.from(bucket).upload(path, blob, { contentType });
  if (error && !isAlreadyExists(error)) throw error;
}

async function syncSlide(op: Op<"slide">, userId: string, kv: KV): Promise<OpResult> {
  const p = op.payload;
  const file = await kv.get<StoredFile>("files", p.filePath);
  if (!file) throw new Error("The slides file is no longer on this device.");
  // Storage only accepts PDF and PowerPoint types, so send the checked type (as online).
  await uploadOnce(
    "lecture-slides",
    p.filePath,
    new Blob([file.blob], { type: p.contentType }),
    p.contentType,
  );
  const { error } = await supabase.from("lecture_slides").insert({
    id: p.slideId,
    class_id: p.classId,
    user_id: userId,
    file_path: p.filePath,
    file_name: p.fileName,
    content_type: p.contentType,
    title: p.title,
  });
  if (error && !isAlreadyExists(error)) throw error;
  // Keep the file for offline viewing, no longer as a pending upload.
  await kv.put("files", p.filePath, { ...file, pending: false });
  return {};
}

async function syncHandwriting(op: Op<"handwriting">, userId: string): Promise<OpResult> {
  const p = op.payload;
  const { error: imageError } = await supabase.storage
    .from("handwriting")
    .upload(p.fields.image_path, p.imageBlob, { contentType: "image/png", upsert: true });
  if (imageError) throw imageError;
  if (p.backgroundBlob && p.fields.background_path) {
    await uploadOnce("handwriting", p.fields.background_path, p.backgroundBlob, "image/png");
  }
  const fields = { ...p.fields, strokes: p.fields.strokes as never };
  const { data: existing, error: readError } = await supabase
    .from("handwriting_pages")
    .select("id")
    .eq("id", p.pageId)
    .maybeSingle();
  if (readError) throw readError;
  if (existing) {
    const { error } = await supabase.from("handwriting_pages").update(fields).eq("id", p.pageId);
    if (error) throw error;
  } else {
    const { error } = await supabase.from("handwriting_pages").insert({
      ...fields,
      id: p.pageId,
      class_id: p.classId,
      user_id: userId,
      transcript: p.fields.transcript ?? "",
    });
    if (error && !isAlreadyExists(error)) throw error;
  }
  // Keep the title the same on every page of this notebook (as online).
  await supabase
    .from("handwriting_pages")
    .update({ notebook_title: p.fields.notebook_title })
    .eq("notebook_id", p.fields.notebook_id)
    .eq("user_id", userId);
  return {};
}

async function syncSummary(op: Op<"summary">): Promise<OpResult> {
  try {
    await summarizeMyNotes({ data: { classId: op.payload.classId } });
    return {};
  } catch (err) {
    // Out of free summaries / nothing to summarize: retrying won't help, so tell the student.
    const message = err instanceof Error ? err.message : "";
    if (message.includes(PRO_REQUIRED))
      return { notice: "Your queued summary needs LectureLoop Pro. Open the class to upgrade." };
    if (/write and save some notes first/i.test(message))
      return { notice: "Your queued summary was skipped: the notes are empty." };
    throw err;
  }
}

export function supabaseHandlers(userId: () => string, kv: KV): Handlers {
  return {
    note: (op) => syncNote(op, userId()),
    slide: (op) => syncSlide(op, userId(), kv),
    handwriting: (op) => syncHandwriting(op, userId()),
    summary: (op) => syncSummary(op),
    review: async (op) => ({ card: await sendReview(op.payload) }),
  };
}
