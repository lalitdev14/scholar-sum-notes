/**
 * Pure outbox rules (no browser APIs): ordering, coalescing repeated edits of one item,
 * retry backoff and error classification. Unit-tested in outbox.test.ts.
 */
import { mergeWithServer } from "@/lib/note-merge";
import { STUDY_OFF } from "@/lib/study-settings";
import type { NewOp, NotePayload, Op, OpResult } from "./types";

export const BACKOFF_BASE_MS = 2_000;
export const BACKOFF_MAX_MS = 5 * 60_000;

/** Delay before retry number `attempts` (1 = first retry): doubles each time, ±20 % jitter. */
export function backoffMs(attempts: number, random: () => number = Math.random): number {
  const exp = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1));
  const jitter = 0.8 + 0.4 * Math.min(1, Math.max(0, random()));
  return Math.min(BACKOFF_MAX_MS, Math.round(exp * jitter));
}

/** Queue order: oldest first, then insertion order. */
export function sortOps<T extends Pick<Op, "createdAt" | "seq">>(ops: T[]): T[] {
  return [...ops].sort((a, b) => a.createdAt - b.createdAt || a.seq - b.seq);
}

/**
 * Adds an op to the queue. A waiting op for the same item (same key) is updated in place, so a
 * note typed offline for an hour is still one upload, at its original place in the queue.
 * An op that is being sent right now (`inflightId`) is never changed: the new op goes after it.
 * Returns the new queue and the op that holds the change.
 */
export function enqueueOp(
  ops: Op[],
  next: NewOp,
  ctx: { now: number; id: string; seq: number; inflightId?: string | null },
): { ops: Op[]; op: Op } {
  const existing = sortOps(ops).find((o) => o.key === next.key && o.id !== ctx.inflightId);
  if (existing && existing.kind === next.kind) {
    const merged = mergeOp(existing, next);
    return { ops: ops.map((o) => (o.id === existing.id ? merged : o)), op: merged };
  }
  const op = {
    ...next,
    id: next.id ?? ctx.id,
    createdAt: ctx.now,
    seq: ctx.seq,
    attempts: 0,
    nextAttemptAt: 0,
  } as Op;
  return { ops: [...ops, op], op };
}

/**
 * The text to send when `next` joins the waiting `was`: `next` itself when it was typed on top of
 * it (it lists that text as sent), else both are merged: two tabs, or the draft of a closed one.
 */
function waitingText(was: Op<"note">, next: NotePayload): Pick<NotePayload, "content" | "sent"> {
  const { content, sent = [] } = was.payload;
  // A failed attempt may have reached the server all the same.
  const maybeThere = was.attempts > 0 ? [...sent, content] : sent;
  const list = (texts: string[]) =>
    texts.length ? { sent: [...new Set(texts)].slice(-MAX_SENT) } : {};
  if (!next.sent || next.sent.includes(content))
    return { content: next.content, ...list(maybeThere) };
  return {
    content: mergeWithServer(next.baseContent, next.sent, next.content, content),
    ...list([...maybeThere, ...next.sent]),
  };
}
const MAX_SENT = 8;

function mergeOp(existing: Op, next: NewOp): Op {
  // New data: try it straight away again.
  const fresh = { attempts: 0, nextAttemptAt: 0, lastError: undefined };
  switch (existing.kind) {
    case "note": {
      const p = next.payload as Op<"note">["payload"];
      return {
        ...existing,
        ...fresh,
        payload: {
          ...existing.payload,
          // The base stays the server copy the first offline edit started from.
          ...waitingText(existing, p),
          editedAt: p.editedAt,
          noteId: existing.payload.noteId ?? p.noteId,
        },
      };
    }
    case "handwriting": {
      const p = next.payload as Op<"handwriting">["payload"];
      return {
        ...existing,
        ...fresh,
        payload: {
          ...p,
          // A background not uploaded yet is still needed by the newer version.
          backgroundBlob: p.backgroundBlob ?? existing.payload.backgroundBlob,
        },
      };
    }
    case "summary":
      // One queued summary per class is enough.
      return { ...existing, ...fresh };
    default:
      return { ...existing, ...fresh, payload: next.payload } as unknown as Op;
  }
}

/** Ops that may run now, in order. A group with an op still waiting to retry is held back. */
export function dueOps(ops: Op[], now: number): Op[] {
  const held = new Set<string>();
  const due: Op[] = [];
  for (const op of sortOps(ops)) {
    if (held.has(op.group)) continue;
    if (op.nextAttemptAt > now) {
      held.add(op.group);
      continue;
    }
    due.push(op);
  }
  return due;
}

/**
 * After an op reached the server: later ops of the same note start from the new server copy.
 * When it was merged with another device's text, they keep their base, so that text isn't
 * overwritten; `sent` tells them which part of the merge is theirs.
 */
export function rebaseAfter(ops: Op[], done: Op, result: OpResult | void): Op[] {
  if (done.kind !== "note" || !result?.note) return ops;
  const note = result.note;
  const merged = note.content.trim() !== done.payload.content.trim();
  return ops.map((o) =>
    o.kind === "note" && o.key === done.key && o.id !== done.id
      ? {
          ...o,
          payload: merged
            ? {
                ...o.payload,
                noteId: note.id,
                sent: [...(o.payload.sent ?? []), done.payload.content],
              }
            : {
                ...o.payload,
                noteId: note.id,
                baseUpdatedAt: note.updatedAt,
                baseContent: note.content,
              },
        }
      : o,
  );
}

export function markFailed(op: Op, error: unknown, now: number, random?: () => number): Op {
  const attempts = op.attempts + 1;
  return {
    ...op,
    attempts,
    nextAttemptAt: now + backoffMs(attempts, random),
    lastError: errorMessage(error).slice(0, 300),
  };
}

/**
 * A flashcard rating the server refused because study mode is off. It stays on the device and is
 * sent again until study mode is back; the student can do nothing about it, so it isn't counted
 * as unsynced, and signing out keeps it.
 */
export function isParked(op: { kind: Op["kind"]; lastError?: string | undefined }): boolean {
  return op.kind === "review" && op.lastError === STUDY_OFF;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error)
    return String((error as { message: unknown }).message);
  return String(error ?? "Unknown error");
}

/**
 * True when the error means "no connection" (the request never got an answer), as opposed to
 * the server refusing it. Covers fetch's TypeError in Chrome/Safari/Firefox and the way
 * supabase-js wraps it.
 */
export function isNetworkError(error: unknown): boolean {
  if (!error) return false;
  const msg = errorMessage(error);
  if (/failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(msg))
    return true;
  if (typeof error === "object") {
    const e = error as { name?: unknown; originalError?: unknown; cause?: unknown };
    if (e.name === "AuthRetryableFetchError") return true;
    if (e.originalError && isNetworkError(e.originalError)) return true;
    if (e.cause && e.cause !== error && isNetworkError(e.cause)) return true;
  }
  return false;
}

/** Supabase "already there" answers: a retried create that had in fact succeeded. */
export function isAlreadyExists(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: unknown; statusCode?: unknown; status?: unknown; message?: unknown };
  if (e.code === "23505") return true;
  if (String(e.statusCode) === "409" || e.status === 409) return true;
  return /already exists|duplicate/i.test(String(e.message ?? ""));
}
