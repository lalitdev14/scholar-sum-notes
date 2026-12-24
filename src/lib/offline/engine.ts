/**
 * Offline engine (browser): opens the signed-in student's device store, restores and saves
 * cached reads, queues writes made offline and sends them when the connection returns.
 * React reads its state through the hooks at the bottom.
 */
import { onlineManager, type QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { waitAtMost } from "@/lib/wait-at-most";
import { supabaseHandlers, type StoredFile } from "./handlers";
import { putServerCard, type StudyCard } from "@/lib/study-cards";
import { dropDraft, dropDrafts, orphanDrafts } from "./drafts";
import {
  PERSIST_MAX_AGE_MS,
  persistKey,
  persistQueries,
  restoreQueries,
  shouldPersist,
  type PersistedQuery,
} from "./persist";
import { isOffline, readLocalSession } from "./session";
import { idbStoreFactory, type KV, type StoreFactory } from "./store";
import { errorMessage, isParked } from "./outbox";
import { SyncQueue, type SyncEvent } from "./sync";
import { STUDY_ACCESS_KEY } from "@/lib/study-access";
import { STUDY_OFF } from "@/lib/study-settings";
import type {
  HandwritingPayload,
  ItemSyncState,
  NotePayload,
  Op,
  OpKind,
  ReviewPayload,
  SlidePayload,
} from "./types";

export const noteKey = (classId: string) => `note:${classId}`;
export const slideKey = (slideId: string) => `slide:${slideId}`;
export const handwritingKey = (pageId: string) => `hw:${pageId}`;
export const summaryKey = (classId: string) => `summary:${classId}`;
const classGroup = (classId: string) => `class:${classId}`;

/** Name of the Cache Storage bucket the service worker keeps signed-in files in (see sw.js). */
export const FILES_CACHE = "lectureloop-files";
/** How many viewed slide files are kept for offline use (files added offline always stay). */
const MAX_CACHED_FILES = 30;
/** How often due retries are checked while the app is open. */
const TICK_MS = 10_000;
/** "Synced" stays next to an item this long after it reached the server. */
const SYNCED_FOR_MS = 60_000;

/** An op as shown in the UI (no file contents). */
export type OpView = {
  id: string;
  kind: OpKind;
  key: string;
  attempts: number;
  lastError?: string | undefined;
  nextAttemptAt: number;
  note?: { classId: string; content: string; editedAt: number };
  slide?: SlidePayload;
  review?: ReviewPayload;
};

export type OfflineState = {
  /** The browser reports a connection and the last request got through. */
  online: boolean;
  userId: string | null;
  ops: OpView[];
  inflightId: string | null;
  lastNetworkFailure: boolean;
  /** Item keys that reached the server recently → when. */
  synced: Record<string, number>;
};

const SERVER_STATE: OfflineState = {
  online: true,
  userId: null,
  ops: [],
  inflightId: null,
  lastNetworkFailure: false,
  synced: {},
};

let state: OfflineState = {
  ...SERVER_STATE,
  online: typeof navigator === "undefined" ? true : navigator.onLine,
};
const listeners = new Set<() => void>();
function setState(patch: Partial<OfflineState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

type Session = {
  userId: string;
  kv: KV;
  queue: SyncQueue;
  client: QueryClient;
  stop: () => void;
};

let factory: StoreFactory = idbStoreFactory;
let session: Session | null = null;
let starting: Promise<Session | null> | null = null;
/** Changes synced since the connection came back (for the "Back online" toast). */
let announce: { count: number } | null = null;
let lastStudyOff: unknown = null;

function toView(op: Op): OpView {
  const view: OpView = {
    id: op.id,
    kind: op.kind,
    key: op.key,
    attempts: op.attempts,
    lastError: op.lastError,
    nextAttemptAt: op.nextAttemptAt,
  };
  if (op.kind === "note")
    view.note = {
      classId: op.payload.classId,
      content: op.payload.content,
      editedAt: op.payload.editedAt,
    };
  if (op.kind === "slide") view.slide = op.payload;
  if (op.kind === "review") view.review = op.payload;
  return view;
}

/** Reads the queue again: another tab may have changed it. */
export async function refreshOps() {
  const s = session;
  if (!s) return;
  const ops = await s.queue.list();
  // Signed out meanwhile.
  if (session !== s) return;
  setState({ ops: ops.map(toView), inflightId: s.queue.inflightId });
}

function onSyncEvent(e: SyncEvent) {
  if (e.type === "start") {
    setState({ inflightId: e.op.id });
    return;
  }
  if (e.type === "fail") {
    if (e.network && state.online) {
      announce ??= { count: 0 };
      setState({ lastNetworkFailure: true, online: false });
    }
    // Turned off while this page was open: the study pages and links close.
    // One answer can fail many ratings at once; it is one reason to ask, not many.
    if (errorMessage(e.error) === STUDY_OFF && e.error !== lastStudyOff) {
      lastStudyOff = e.error;
      void session?.client.invalidateQueries({ queryKey: STUDY_ACCESS_KEY });
    }
    void refreshOps();
    return;
  }
  if (e.type === "done") {
    if (state.lastNetworkFailure || !state.online)
      setState({ lastNetworkFailure: false, online: !isOffline() });
    setState({ synced: { ...state.synced, [e.op.key]: Date.now() } });
    if (announce) announce.count++;
    afterSync(e.op, e.result ?? {});
  }
  void refreshOps();
}

/** Brings the open pages up to date after a write reached the server. */
function afterSync(
  op: Op,
  result: {
    note?: { id: string; content: string; updatedAt: string };
    card?: StudyCard | null;
    notice?: string;
  },
) {
  const client = session?.client;
  if (result.notice) toast.message(result.notice);
  if (!client) return;
  switch (op.kind) {
    case "note": {
      const classId = op.payload.classId;
      if (result.note) {
        const note = result.note;
        client.setQueryData(
          ["my-note", classId],
          (old: Record<string, unknown> | null | undefined) => ({
            summary: "",
            key_points: [],
            summary_updated_at: null,
            ...(old ?? {}),
            id: note.id,
            content: note.content,
            updated_at: note.updatedAt,
          }),
        );
        noteKeeper?.synced(classId, note);
      }
      void client.invalidateQueries({ queryKey: ["classes"] });
      break;
    }
    case "slide":
      void client.invalidateQueries({ queryKey: ["lecture-slides", op.payload.classId] });
      break;
    case "handwriting":
      void client.invalidateQueries({ queryKey: ["handwriting", op.payload.classId] });
      break;
    case "summary":
      void client.invalidateQueries({ queryKey: ["my-note", op.payload.classId] });
      void client.invalidateQueries({ queryKey: ["classes"] });
      void client.invalidateQueries({ queryKey: ["my-plan"] });
      break;
    case "review":
      void putServerCard(client, op.payload.cardId, result.card ?? null);
      break;
  }
}

/** Sends what is due; reports "Back online — synced N changes" once the queue has drained. */
export async function syncNow(): Promise<void> {
  const s = session;
  if (!s || isOffline()) return;
  const summary = await s.queue.run();
  // Still offline: keep counting until the queue gets through.
  if (announce && !summary.offline) {
    const n = announce.count;
    announce = null;
    if (n > 0) toast.success(`Back online — synced ${n} change${n === 1 ? "" : "s"}`);
  }
}

/** "Try again": sends everything that is waiting now, as coming back online does. */
export async function retrySync(): Promise<void> {
  await session?.queue.retryNow();
  await syncNow();
}

function handleOnline() {
  onlineManager.setOnline(true);
  setState({ online: true, lastNetworkFailure: false });
  announce ??= { count: 0 };
  void session?.queue.retryNow().then(syncNow);
}

function handleOffline() {
  onlineManager.setOnline(false);
  setState({ online: false });
  announce ??= { count: 0 };
}

/** The tabs of this browser share one outbox: only one changes it at a time. */
async function withOutboxLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  if (typeof navigator === "undefined" || !navigator.locks) return fn();
  let ran = false;
  try {
    return await navigator.locks.request(
      `lectureloop:outbox:${userId}`,
      { signal: AbortSignal.timeout(3000) },
      () => {
        ran = true;
        return fn();
      },
    );
  } catch (err) {
    // The lock wasn't free in time (a suspended tab): saving matters more.
    if (ran) throw err;
    return fn();
  }
}

async function open(client: QueryClient): Promise<Session | null> {
  const local = readLocalSession();
  if (!local) return null;
  if (session && session.userId === local.userId) {
    session.client = client;
    return session;
  }
  if (session) {
    // Another account signed in on this device (in another tab): drop the previous one's reads.
    stopSession();
    client.clear();
  }
  let kv: KV;
  try {
    kv = await factory.open(local.userId);
  } catch (err) {
    console.warn("[offline] device storage unavailable", err);
    return null;
  }
  const userId = local.userId;
  const queue = new SyncQueue(
    kv,
    supabaseHandlers(() => userId, kv),
    { onEvent: onSyncEvent, exclusive: (fn) => withOutboxLock(userId, fn) },
  );
  try {
    await restoreQueries(kv, client);
  } catch (err) {
    console.warn("[offline] could not restore cached data", err);
  }
  try {
    await adoptDrafts(userId, queue);
  } catch (err) {
    console.warn("[offline] could not queue unsaved notes", err);
  }
  const unpersist = persistQueries(kv, client);
  const tick = setInterval(() => {
    if (!isOffline() && state.ops.some((o) => o.nextAttemptAt <= Date.now())) void syncNow();
  }, TICK_MS);
  window.addEventListener("online", handleOnline);
  window.addEventListener("offline", handleOffline);
  const s: Session = {
    userId,
    kv,
    queue,
    client,
    stop: () => {
      unpersist();
      clearInterval(tick);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      kv.close();
    },
  };
  session = s;
  // TanStack Query assumes "online" until an event says otherwise; start from the truth.
  onlineManager.setOnline(!isOffline());
  setState({ userId, online: !isOffline() });
  await refreshOps();
  if (state.ops.length && !isOffline()) {
    announce ??= { count: 0 };
    void syncNow();
  }
  return s;
}

/**
 * Starts the engine for the student signed in on this device (no-op when already running for
 * them). Safe to call from several places; resolves once cached data is restored.
 */
export function startOffline(client: QueryClient): Promise<Session | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  const local = readLocalSession();
  if (session && local && session.userId === local.userId) {
    session.client = client;
    return Promise.resolve(session);
  }
  starting ??= open(client).finally(() => {
    starting = null;
  });
  return starting;
}

/** Queues typed notes a closed or crashed tab didn't get to save (see drafts.ts). */
async function adoptDrafts(userId: string, queue: SyncQueue) {
  for (const { key, draft } of await orphanDrafts(userId)) {
    await queue.enqueue({
      kind: "note",
      key: noteKey(draft.classId),
      group: classGroup(draft.classId),
      // `sent` set: merged with what may be waiting for this class already.
      payload: { ...draft, sent: draft.sent ?? [], newNoteId: crypto.randomUUID() },
    });
    dropDraft(key);
  }
}

function stopSession() {
  session?.stop();
  session = null;
  setState({ ...SERVER_STATE, online: !isOffline() });
}

/* ------------------------------------------------------------------ queueing writes */

async function ready(): Promise<Session> {
  const s = session ?? (await starting);
  if (!s) throw new Error("Offline saving isn't available. Check that you're signed in.");
  return s;
}

function kick() {
  if (!isOffline()) void syncNow();
}

/** Saves typed notes on the device and queues them for the server. */
export async function queueNote(
  input: Omit<NotePayload, "newNoteId" | "editedAt"> & { editedAt?: number },
): Promise<void> {
  const s = await ready();
  await s.queue.enqueue({
    kind: "note",
    key: noteKey(input.classId),
    group: classGroup(input.classId),
    payload: { ...input, newNoteId: crypto.randomUUID(), editedAt: input.editedAt ?? Date.now() },
  });
  await refreshOps();
  kick();
}

/** Stores a PDF picked offline and queues its upload. Returns the slide as listed in the UI. */
export async function queueSlide(
  file: Blob,
  input: { classId: string; fileName: string; contentType: string },
): Promise<SlidePayload> {
  const s = await ready();
  const slideId = crypto.randomUUID();
  const ext = input.contentType === "application/pdf" ? "pdf" : "pptx";
  const payload: SlidePayload = {
    classId: input.classId,
    slideId,
    filePath: `${s.userId}/${input.classId}/${crypto.randomUUID()}.${ext}`,
    fileName: input.fileName.slice(0, 255),
    title: input.fileName.replace(/\.(pdf|pptx)$/i, "").slice(0, 120),
    contentType: input.contentType,
    createdAt: new Date().toISOString(),
  };
  const stored: StoredFile = {
    blob: new Blob([file], { type: input.contentType }),
    name: payload.fileName,
    type: input.contentType,
    savedAt: Date.now(),
    pending: true,
  };
  await s.kv.put("files", payload.filePath, stored);
  await s.queue.enqueue({
    kind: "slide",
    key: slideKey(slideId),
    group: slideKey(slideId),
    payload,
  });
  await refreshOps();
  kick();
  return payload;
}

/** Keeps a handwritten page on the device and queues it for the server. */
export async function queueHandwriting(payload: HandwritingPayload): Promise<void> {
  const s = await ready();
  await s.queue.enqueue({
    kind: "handwriting",
    key: handwritingKey(payload.pageId),
    group: handwritingKey(payload.pageId),
    payload,
  });
  await refreshOps();
  kick();
}

/** Queues "Summarize my notes" to run once online (after the notes themselves are sent). */
export async function queueSummary(classId: string): Promise<void> {
  const s = await ready();
  await s.queue.enqueue({
    kind: "summary",
    key: summaryKey(classId),
    group: classGroup(classId),
    payload: { classId },
  });
  await refreshOps();
  kick();
}

/** Keeps a flashcard rating on the device and queues it for the server. */
export async function queueReview(payload: ReviewPayload): Promise<void> {
  const s = await ready();
  await s.queue.enqueue({
    kind: "review",
    key: `review:${payload.reviewId}`,
    // Ratings of one card are sent in order; one card never holds back another.
    group: `study-card:${payload.cardId}`,
    payload,
  });
  await refreshOps();
  kick();
}

/** Drops queued writes for an item (e.g. slides removed before they were uploaded). */
export async function removeQueued(key: string): Promise<void> {
  const s = await ready();
  for (const op of await s.queue.list()) {
    if (op.key === key && op.id !== s.queue.inflightId) await s.queue.remove(op.id);
  }
  await refreshOps();
}

/**
 * Drops a class's queued notes before they are deleted, waiting for one being sent right now.
 * Throws when that takes too long: it would create the notes again.
 */
export async function removeQueuedNote(classId: string): Promise<void> {
  const s = await ready();
  for (let waited = 0; waited < 10_000; waited += 100) {
    await removeQueued(noteKey(classId));
    if (!(await s.queue.list()).some((o) => o.key === noteKey(classId))) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Your notes are still syncing. Please try again in a moment.");
}

/* ------------------------------------------------------------------ files */

/** A slide file kept on this device (added offline, or viewed before), or null. */
export async function getStoredFile(path: string): Promise<Blob | null> {
  const s = session ?? (await starting);
  if (!s) return null;
  try {
    const f = await s.kv.get<StoredFile>("files", path);
    return f?.blob ?? null;
  } catch {
    return null;
  }
}

/** Keeps a downloaded slide file for offline viewing (oldest viewed files make room). */
export async function storeFile(path: string, blob: Blob, name = ""): Promise<void> {
  const s = session;
  if (!s) return;
  try {
    const existing = await s.kv.get<StoredFile>("files", path);
    if (existing?.pending) return;
    await s.kv.put("files", path, { blob, name, type: blob.type, savedAt: Date.now() });
    const all = await s.kv.entries<StoredFile>("files");
    const viewed = all.filter(([, f]) => !f.pending).sort((a, b) => b[1].savedAt - a[1].savedAt);
    for (const [key] of viewed.slice(MAX_CACHED_FILES)) await s.kv.delete("files", key);
  } catch {
    /* storage full: just not available offline */
  }
}

export async function forgetFile(path: string): Promise<void> {
  try {
    await session?.kv.delete("files", path);
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ sign-out */

/** The typed notes of open class pages (typed-notes-client.ts), which sign-out has to save. */
export type NoteKeeper = {
  /** Saves what isn't saved yet, on the server or in the queue. */
  flush: () => Promise<void>;
  /** Classes whose notes are neither on the server nor in the queue. */
  unsaved: () => number;
  /** Queued notes reached the server. */
  synced: (classId: string, note: { id: string; content: string; updatedAt: string }) => void;
  /** Forgets everything: the student signed out. */
  abandon: () => void;
};
let noteKeeper: NoteKeeper | null = null;
export function setNoteKeeper(k: NoteKeeper) {
  noteKeeper = k;
}

/** Number of changes saved only on this device (not ratings waiting for study mode's return). */
export function unsyncedCount(): number {
  return state.ops.filter((o) => !isParked(o)).length;
}

/**
 * Before signing out: warns when changes haven't reached the server yet (returns false if the
 * student cancels), then deletes this student's offline data from the device. Only ratings that
 * wait for study mode to come back stay (random card ids, no text), for their next sign-in here.
 */
export async function prepareSignOut(opts: { confirm?: (msg: string) => boolean } = {}) {
  const ask = opts.confirm ?? ((m: string) => window.confirm(m));
  if (noteKeeper?.unsaved()) {
    await waitAtMost(noteKeeper.flush(), 6000);
  }
  const n = unsyncedCount() + (noteKeeper?.unsaved() ?? 0);
  if (
    n > 0 &&
    !ask(
      `${n} change${n === 1 ? " is" : "s are"} saved only on this device and not synced yet. ` +
        "Signing out deletes them. Sign out anyway?",
    )
  )
    return false;
  await clearOfflineData();
  return true;
}

/** Deletes the signed-in (or last) student's offline data: queue, files, cached reads. */
export async function clearOfflineData(userId?: string): Promise<void> {
  const id = userId ?? session?.userId ?? readLocalSession()?.userId;
  const client = session?.client;
  const parked =
    session && session.userId === id
      ? (await session.queue.list().catch(() => [])).filter(isParked)
      : [];
  noteKeeper?.abandon();
  stopSession();
  announce = null;
  client?.clear();
  if (id) dropDrafts(id);
  if (id) await factory.destroy(id);
  if (id && parked.length) {
    try {
      const kv = await factory.open(id);
      for (const op of parked) await kv.put("outbox", op.id, op);
      kv.close();
    } catch {
      /* no device storage */
    }
  }
  try {
    if (typeof caches !== "undefined") await caches.delete(FILES_CACHE);
  } catch {
    /* ignore */
  }
}

/**
 * Everything readable on this device for the signed-in student: cached reads (saved ones and
 * those in memory, the newer of the two) and typed notes that haven't synced yet.
 */
export async function readDeviceCopies(): Promise<{
  reads: PersistedQuery[];
  unsyncedNotes: { classId: string; content: string }[];
}> {
  const s = session ?? (await starting);
  if (!s) return { reads: [], unsyncedNotes: [] };
  const reads = new Map<string, PersistedQuery>();
  for (const [key, row] of await s.kv.entries<PersistedQuery>("queries"))
    if (row && Date.now() - row.updatedAt <= PERSIST_MAX_AGE_MS) reads.set(key, row);
  for (const q of s.client.getQueryCache().getAll()) {
    if (!shouldPersist(q.queryKey) || q.state.data === undefined) continue;
    const key = persistKey(q.queryKey);
    if ((reads.get(key)?.updatedAt ?? 0) <= q.state.dataUpdatedAt)
      reads.set(key, {
        queryKey: q.queryKey,
        data: q.state.data,
        updatedAt: q.state.dataUpdatedAt,
      });
  }
  return { reads: [...reads.values()], unsyncedNotes: state.ops.flatMap((o) => o.note ?? []) };
}

/* ------------------------------------------------------------------ React */

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useOfflineState(): OfflineState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => SERVER_STATE,
  );
}

/** The state right now, for code outside React. */
export const currentOfflineState = () => state;

/** False while the device is offline (or the last request found no connection). */
export function useOnline(): boolean {
  return useOfflineState().online;
}

export function itemSyncState(s: OfflineState, key: string, now = Date.now()): ItemSyncState {
  const op = s.ops.find((o) => o.key === key);
  if (op) {
    if (op.id === s.inflightId) return "syncing";
    if (op.lastError && s.online && !s.lastNetworkFailure) return "error";
    return "pending";
  }
  const at = s.synced[key];
  return at && now - at < SYNCED_FOR_MS ? "synced" : null;
}

export function useItemSyncState(key: string): ItemSyncState {
  return itemSyncState(useOfflineState(), key);
}

/** The newest unsynced device copy of a class's notes, if any. */
export function pendingNote(s: OfflineState, classId: string) {
  const mine = s.ops.filter((o) => o.key === noteKey(classId));
  return mine[mine.length - 1]?.note ?? null;
}

/** Slides added offline for a class that haven't been uploaded yet. */
export function pendingSlides(s: Pick<OfflineState, "ops">, classId: string): SlidePayload[] {
  return s.ops.flatMap((o) => (o.slide && o.slide.classId === classId ? [o.slide] : []));
}

/** Test hook: use another store (e.g. in memory). */
export function __setStoreFactory(f: StoreFactory) {
  factory = f;
}
