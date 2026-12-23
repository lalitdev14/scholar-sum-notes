/**
 * Typed notes that are neither on the server nor in the offline queue yet, kept in local storage
 * because it is the only storage that is certain to be written while a tab closes. The next time
 * the app opens, drafts whose tab is gone move to the offline queue, which sends them.
 *
 * Each tab holds a Web Lock while it has drafts, so another tab never takes a live tab's draft.
 * A tab that closes or reloads normally marks its drafts `closed`; the lock covers crashes.
 */
import { conflictLabel, withConflictCopy } from "./conflict";
import type { NotePayload } from "./types";

export type NoteDraft = Omit<NotePayload, "newNoteId">;

const PREFIX = "lectureloop:note-draft:";
const userPrefix = (userId: string) => `${PREFIX}${userId}:`;
const tabId = Math.random().toString(36).slice(2) + Date.now().toString(36);
const lockName = (tab: string) => `${PREFIX}tab:${tab}`;

let locked = false;
function holdLock() {
  if (locked || typeof navigator === "undefined" || !navigator.locks) return;
  locked = true;
  // Held until the tab is gone; the browser releases it even after a crash.
  void navigator.locks.request(lockName(tabId), () => new Promise<void>(() => {})).catch(() => {});
}

const keyFor = (userId: string, classId: string) => `${userPrefix(userId)}${classId}:${tabId}`;

type StoredDraft = NoteDraft & { closed?: boolean };

export function keepDraft(userId: string, note: NoteDraft, closed: boolean) {
  const draft: StoredDraft = { ...note, closed };
  holdLock();
  const key = keyFor(userId, draft.classId);
  try {
    localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Storage nearly full: the text matters most.
    try {
      const small: StoredDraft = { ...draft, baseContent: null, sent: [] };
      localStorage.setItem(key, JSON.stringify(small));
    } catch {
      /* no storage: autosave is all there is */
    }
  }
}

export function forgetDraft(userId: string, classId: string) {
  dropDraft(keyFor(userId, classId));
}

export function dropDraft(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

function draftKeys(userId: string): string[] {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith(userPrefix(userId)));
  } catch {
    return [];
  }
}

/** Deletes a student's drafts from this device (sign-out). */
export function dropDrafts(userId: string) {
  for (const key of draftKeys(userId)) dropDraft(key);
}

/** This student's drafts whose tab is gone, oldest first. */
export async function orphanDrafts(userId: string): Promise<{ key: string; draft: NoteDraft }[]> {
  const keys = draftKeys(userId);
  if (!keys.length) return [];
  let held = new Set<string | undefined>();
  try {
    held = new Set((await navigator.locks.query()).held?.map((l) => l.name));
  } catch {
    /* no Web Locks: take them all; a live tab's next save then finds its own text */
  }
  const found: { key: string; draft: NoteDraft }[] = [];
  for (const key of keys) {
    const tab = key.slice(key.lastIndexOf(":") + 1);
    if (tab === tabId) continue;
    try {
      const stored = JSON.parse(localStorage.getItem(key) ?? "null") as StoredDraft | null;
      if (stored && !stored.closed && held.has(lockName(tab))) continue;
      const { closed: _closed, ...draft } = stored ?? ({} as Partial<StoredDraft>);
      if (draft.classId && typeof draft.content === "string" && draft.content)
        found.push({ key, draft: draft as NoteDraft });
      else dropDraft(key);
    } catch {
      dropDraft(key);
    }
  }
  return found.sort((a, b) => a.draft.editedAt - b.draft.editedAt);
}

/**
 * What to queue for a draft when `waiting` is already queued for the same class (null: nothing
 * to do). Two tabs' texts are both kept, the newer one first.
 */
export function mergeDraft(
  waiting: Pick<NotePayload, "content" | "editedAt"> | null,
  draft: NoteDraft,
): NoteDraft | null {
  if (!waiting || draft.sent?.includes(waiting.content)) return draft;
  if (waiting.content.includes(draft.content)) return null;
  if (draft.content.includes(waiting.content)) return draft;
  const [newer, older] = draft.editedAt >= waiting.editedAt ? [draft, waiting] : [waiting, draft];
  return {
    ...draft,
    editedAt: newer.editedAt,
    content: withConflictCopy(
      newer.content,
      older.content,
      conflictLabel("device", older.editedAt),
    ),
  };
}
