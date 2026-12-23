/**
 * Typed notes are never lost (REQ-2026-12-23-typed-notes-are-never-lost): the decisions, without
 * any browser or React code. `NoteSaver` (typed-notes-saver.ts) carries them out.
 */
import { carryEdits } from "@/lib/offline/conflict";

/** The note as the server has it. */
export type ServerCopy = { id: string; content: string; updatedAt: string };

export type EditorState = {
  /** What the student sees in the editor. */
  text: string;
  /** The server copy the text was based on (null: none seen yet). */
  base: ServerCopy | null;
  /** Texts sent from here whose arrival isn't confirmed yet: they may be on the server. */
  sent: readonly string[];
};

export type Decision =
  /** An answer from before the copy the editor already has. */
  | { action: "ignore" }
  /** The server has text we know: later saves build on this copy, the editor isn't touched. */
  | { action: "rebase" }
  /** Put this text in the editor; nothing the student typed is missing from it. */
  | { action: "show"; text: string }
  /** The student has unsaved text and the server has something else: let them choose. */
  | { action: "offer" };

export const AUTOSAVE_IDLE_MS = 3_000;
export const AUTOSAVE_MAX_MS = 30_000;
/** Offline, edits go to the device this soon after typing stops. */
export const DEVICE_SAVE_MS = 300;
const RETRY_MAX_MS = 60_000;

const same = (a: string, b: string) => a.trim() === b.trim();

/**
 * True when `a` was written before `b`. Falls back to comparing the text, because the database
 * reports microseconds and Date only keeps milliseconds.
 */
export function isOlder(a: string, b: string): boolean {
  const x = Date.parse(a);
  const y = Date.parse(b);
  if (Number.isFinite(x) && Number.isFinite(y) && x !== y) return x < y;
  return a < b;
}

/** What to do with a copy of the note that arrived from the server. */
export function decideServerCopy(state: EditorState, incoming: ServerCopy): Decision {
  const { text, base, sent } = state;
  if (base && base.id === incoming.id && isOlder(incoming.updatedAt, base.updatedAt))
    return { action: "ignore" };
  // E.g. only the AI summary changed, or the answer to our own save.
  if (same(incoming.content, base?.content ?? "")) return { action: "rebase" };
  if (same(incoming.content, text)) return { action: "rebase" };
  if (sent.some((s) => same(s, incoming.content))) return { action: "rebase" };
  if (text === (base?.content ?? "")) return { action: "show", text: incoming.content };
  // Our text was merged with another device's: keep the merge, with what was typed since.
  for (const s of [...sent].reverse()) {
    const merged = carryEdits(incoming.content, s, text);
    if (merged !== null) return { action: "show", text: merged };
  }
  if (sent.includes(text) && incoming.content.includes(text.trim()))
    return { action: "show", text: incoming.content };
  return { action: "offer" };
}

/** How long to wait before saving by itself. */
export function autosaveDelay(s: {
  now: number;
  lastEditAt: number;
  /** The oldest edit not saved yet. */
  firstUnsavedAt: number;
  /** Edits go to this device (offline, or behind a copy still waiting to sync). */
  toDevice: boolean;
  /** Saves that failed in a row. */
  failures: number;
}): number {
  const idle = s.toDevice ? DEVICE_SAVE_MS : AUTOSAVE_IDLE_MS;
  const due = Math.min(s.lastEditAt + idle, s.firstUnsavedAt + AUTOSAVE_MAX_MS) - s.now;
  const backoff = s.failures
    ? Math.min(RETRY_MAX_MS, AUTOSAVE_IDLE_MS * 2 ** Math.min(s.failures, 6))
    : 0;
  return Math.max(0, due, backoff);
}
