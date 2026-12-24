/**
 * Keeps the signed-in student's cached reads (TanStack Query) in their device store, so the
 * dashboard, classes, notes, slide lists and handwriting they opened before show offline.
 * Entries live in the per-user database (see store.ts) and are restored only for that user.
 */
import { hashKey, type QueryClient, type QueryKey } from "@tanstack/react-query";
import type { KV } from "./store";

/** Reads worth keeping for offline use (first element of the query key). */
export const PERSISTED_QUERY_ROOTS = new Set([
  "class",
  "classes",
  "my-note",
  "my-enrollments",
  "dashboard-profile",
  "my-profile",
  "my-roles",
  "is-admin",
  "my-plan",
  "approved-plan",
  "my-university-theme",
  "welcome-home",
  "my-notes-library",
  "class-sections",
  "academic-calendar",
  "class-completion",
  "lecture-slides",
  "shared-slides",
  "slide-bookmarks",
  "handwriting",
  "recordings",
  "transcript-text",
  "study-cards",
  "study-access",
]);

/** Cached reads older than this are not restored. */
export const PERSIST_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export type PersistedQuery = { queryKey: QueryKey; data: unknown; updatedAt: number };

export function shouldPersist(queryKey: QueryKey): boolean {
  return typeof queryKey[0] === "string" && PERSISTED_QUERY_ROOTS.has(queryKey[0]);
}

/** Store key for a query: the same hash TanStack Query uses, so equal keys share one entry. */
export function persistKey(queryKey: QueryKey): string {
  return hashKey(queryKey);
}

/** Puts saved reads back into the query cache (never over newer data already there). */
export async function restoreQueries(kv: KV, client: QueryClient, now = Date.now()) {
  const rows = await kv.entries<PersistedQuery>("queries");
  let restored = 0;
  for (const [key, row] of rows) {
    if (!row || now - row.updatedAt > PERSIST_MAX_AGE_MS) {
      void kv.delete("queries", key);
      continue;
    }
    const state = client.getQueryState(row.queryKey);
    if (state?.data !== undefined && state.dataUpdatedAt >= row.updatedAt) continue;
    client.setQueryData(row.queryKey, row.data, { updatedAt: row.updatedAt });
    restored++;
  }
  return restored;
}

/** Saves successful reads as they arrive (debounced). Returns the unsubscribe function. */
export function persistQueries(kv: KV, client: QueryClient, delayMs = 150): () => void {
  const pending = new Map<string, PersistedQuery>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    timer = null;
    const batch = [...pending.entries()];
    pending.clear();
    for (const [key, row] of batch) {
      kv.put("queries", key, row).catch(() => {
        /* not cloneable or storage full: skip this one */
      });
    }
  };
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") return;
    const q = event.query;
    if (!shouldPersist(q.queryKey) || q.state.data === undefined) return;
    pending.set(persistKey(q.queryKey), {
      queryKey: q.queryKey,
      data: q.state.data,
      updatedAt: q.state.dataUpdatedAt || Date.now(),
    });
    timer ??= setTimeout(flush, delayMs);
  });
  // Leaving the page (full reload, closing the tab): write what is waiting straight away.
  const onHide = () => {
    if (timer) clearTimeout(timer);
    flush();
  };
  if (typeof window !== "undefined") window.addEventListener("pagehide", onHide);
  return () => {
    if (typeof window !== "undefined") window.removeEventListener("pagehide", onHide);
    unsubscribe();
    if (timer) clearTimeout(timer);
    flush();
  };
}
