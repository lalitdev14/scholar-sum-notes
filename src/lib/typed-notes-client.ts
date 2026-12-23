/** Connects each class's `NoteSaver` to the server, the offline queue and the page's life. */
import type { QueryClient } from "@tanstack/react-query";
import { myNoteChangedAt, myNoteQueryOptions } from "@/lib/class-queries";
import { saveNote } from "@/lib/notes.functions";
import { forgetDraft, keepDraft } from "@/lib/offline/drafts";
import {
  currentOfflineState,
  pendingNote,
  queueNote,
  refreshOps,
  setNoteKeeper,
  syncNow,
} from "@/lib/offline/engine";
import { isNetworkError } from "@/lib/offline/outbox";
import { isOffline, readLocalSession } from "@/lib/offline/session";
import type { ServerCopy } from "@/lib/typed-notes";
import { NoteSaver, type SaverDeps } from "@/lib/typed-notes-saver";

/** A save without an answer for this long counts as "no connection". */
const SAVE_TIMEOUT_MS = 30_000;

/** One per student and class for as long as the app is open. */
const savers = new Map<string, NoteSaver>();

async function send(input: Parameters<SaverDeps["save"]>[0]) {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("Network request failed: no answer"));
      abort.abort();
    }, SAVE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([saveNote({ data: input, signal: abort.signal }), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Updates the cached note, so other pages and an offline visit show what was just saved. */
function rememberSaved(client: QueryClient, classId: string, note: ServerCopy) {
  const queryKey = ["my-note", classId];
  client.setQueryData(queryKey, (old: Record<string, unknown> | null | undefined) => ({
    summary: "",
    key_points: [],
    summary_updated_at: null,
    ...(old ?? {}),
    id: note.id,
    content: note.content,
    updated_at: note.updatedAt,
  }));
  // A refresh already on its way may bring the text from before this save: ask again.
  if (client.isFetching({ queryKey })) void client.invalidateQueries({ queryKey });
}

/* ------------------------------------------------------------------ other tabs */

type Message = { classId: string; note: ServerCopy | null };

/** Tells this student's other tabs what was saved (`note`) or deleted (null). */
let channel: { userId: string; port: BroadcastChannel } | null = null;

function listenToTabs(client: QueryClient, userId: string) {
  if (channel?.userId === userId || !userId || typeof BroadcastChannel === "undefined") return;
  channel?.port.close();
  const port = new BroadcastChannel(`lectureloop:notes:${userId}`);
  channel = { userId, port };
  port.onmessage = async ({ data }: MessageEvent<Message>) => {
    const { classId, note } = data;
    // The other tab may have sent this tab's queued text along.
    await refreshOps();
    if (channel?.port !== port || readLocalSession()?.userId !== userId) return;
    const saver = savers.get(`${userId}:${classId}`);
    if (note && saver?.getSnapshot().noteId === note.id) saver.receive(note);
    else if (saver) void saver.check();
    if (note && client.getQueryData(["my-note", classId])) rememberSaved(client, classId, note);
  };
}

function tellTabs(classId: string, note: ServerCopy | null) {
  try {
    channel?.port.postMessage({ classId, note } satisfies Message);
  } catch {
    /* they find out at their next look */
  }
}

async function look(client: QueryClient, classId: string, updatedAt: string | null) {
  const changedAt = await myNoteChangedAt(classId);
  if (changedAt === null) return null;
  if (changedAt === updatedAt) return "same";
  const row = await client.fetchQuery({ ...myNoteQueryOptions(classId), staleTime: 0 });
  return row && { id: row.id, content: row.content, updatedAt: row.updated_at };
}

export function getNoteSaver(client: QueryClient, classId: string): NoteSaver {
  listen();
  const userId = readLocalSession()?.userId ?? "";
  const key = `${userId}:${classId}`;
  listenToTabs(client, userId);
  const existing = savers.get(key);
  if (existing) return existing;
  const allowed = () => userId !== "" && readLocalSession()?.userId === userId;
  const saver = new NoteSaver(classId, {
    save: send,
    queue: queueNote,
    queuedText: (id) => pendingNote(currentOfflineState(), id)?.content ?? null,
    offline: () => isOffline() || !currentOfflineState().online,
    allowed,
    onSaved: (id, note) => {
      rememberSaved(client, id, note);
      tellTabs(id, note);
    },
    look: (id, updatedAt) => look(client, id, updatedAt),
    onGone: (id) => {
      client.setQueryData(["my-note", id], null);
      void client.invalidateQueries({ queryKey: ["classes"] });
    },
    onDeleted: (id) => tellTabs(id, null),
    keepDraft: (id, draft, closing) => {
      if (!draft) forgetDraft(userId, id);
      else if (allowed()) keepDraft(userId, draft, closing);
    },
    isNetworkError,
  });
  savers.set(key, saver);
  return saver;
}

let listening = false;
function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  const all = () => [...savers.values()];
  // Phones may close a hidden tab without another word, so both events write the draft.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "hidden") return;
    for (const s of all()) {
      s.writeDraft();
      void s.save();
    }
  });
  window.addEventListener("pagehide", () => {
    for (const s of all()) s.writeDraft({ closing: true });
  });
  // Back from the browser's page cache: this tab looks after its drafts again.
  window.addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    for (const s of all()) {
      s.writeDraft();
      s.poke();
    }
  });
  setNoteKeeper({
    flush: async () => {
      await Promise.all(all().map((s) => (s.hasUnsaved() ? s.leave() : undefined)));
      await syncNow();
    },
    unsaved: () => all().filter((s) => s.hasUnsaved()).length,
    abandon: () => {
      for (const s of all()) s.abandon();
      savers.clear();
      channel?.port.close();
      channel = null;
    },
    synced: tellTabs,
  });
}
