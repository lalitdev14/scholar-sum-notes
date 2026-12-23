/**
 * Offline notes and slides (REQ-2026-12-01-offline-notes-and-slides): the shapes of queued
 * writes ("ops") kept in the device outbox until they reach the server.
 */
import type { StudyCard } from "@/lib/study-cards";
import type { Rating } from "@/lib/study-schedule";

export type NotePayload = {
  classId: string;
  /** Id of the server note this device copy was based on (null: no server note seen yet). */
  noteId: string | null;
  /** Id used if the note has to be created, so a retried create never makes a second note. */
  newNoteId: string;
  content: string;
  /** `updated_at` of the server copy the device copy was based on. */
  baseUpdatedAt: string | null;
  /** Content of that server copy (to tell a real edit elsewhere from e.g. a new summary). */
  baseContent: string | null;
  /** Texts saved from here whose answer never came: the server may have one of them. */
  sent?: string[];
  /** When the student last typed (ms), to decide which version is the latest. */
  editedAt: number;
};

export type SlidePayload = {
  classId: string;
  /** `lecture_slides.id`, chosen on the device so retries never add a second row. */
  slideId: string;
  /** Storage path; the file itself is kept in the device file store under this path. */
  filePath: string;
  fileName: string;
  title: string;
  contentType: string;
  createdAt: string;
};

export type HandwritingFields = {
  image_path: string;
  notebook_id: string;
  notebook_title: string;
  page_index: number;
  strokes: unknown;
  paper: string;
  page_height: number;
  background_path: string | null;
  transcript?: string;
};

export type HandwritingPayload = {
  classId: string;
  /** `handwriting_pages.id`, chosen on the device for new pages. */
  pageId: string;
  imageBlob: Blob;
  /** A slide background still to upload (PNG), or null when there is none / already uploaded. */
  backgroundBlob: Blob | null;
  fields: HandwritingFields;
};

export type SummaryPayload = { classId: string };

/** One flashcard rating. `reviewId` makes a retried rating count once (unique in the database). */
export type ReviewPayload = {
  reviewId: string;
  cardId: string;
  rating: Rating;
  reviewedAt: string;
  /** The student's local date when they rated the card. */
  reviewDay: string;
};

export type OpKind = "note" | "slide" | "handwriting" | "summary" | "review";

type PayloadOf = {
  note: NotePayload;
  slide: SlidePayload;
  handwriting: HandwritingPayload;
  summary: SummaryPayload;
  review: ReviewPayload;
};

export type Op<K extends OpKind = OpKind> = K extends OpKind
  ? {
      /** Unique per op; also the idempotency key handlers use. */
      id: string;
      kind: K;
      /** Ops with the same key describe the same item; a newer one replaces a waiting one. */
      key: string;
      /** Ops in one group run in order: a failing op holds back later ops of its group. */
      group: string;
      /** Order in the queue (ms), with `seq` as tie-breaker. */
      createdAt: number;
      seq: number;
      attempts: number;
      /** Not tried again before this time (ms) — retry backoff. */
      nextAttemptAt: number;
      lastError?: string | undefined;
      payload: PayloadOf[K];
    }
  : never;

export type NewOp<K extends OpKind = OpKind> = K extends OpKind
  ? Pick<Op<K>, "kind" | "key" | "group" | "payload"> & { id?: string }
  : never;

/** What a handler reports back after an op reached the server. */
export type OpResult = {
  /** Note ops: the server copy after the write (used to rebase later ops of the same note). */
  note?: { id: string; content: string; updatedAt: string };
  /** Review ops: the card with its new schedule, or null when the card no longer exists. */
  card?: StudyCard | null;
  /** Something the student should hear about (e.g. a queued summary that could not run). */
  notice?: string;
};

export type Handlers = { [K in OpKind]: (op: Op<K>) => Promise<OpResult | void> };

/** Per-item sync state shown next to notes and slides. */
export type ItemSyncState = "pending" | "syncing" | "synced" | "error" | null;
