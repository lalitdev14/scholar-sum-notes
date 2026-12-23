/**
 * Offline search: looks through the reads already kept on this device (see offline/persist.ts)
 * and notes typed here that haven't synced yet. Nothing is fetched.
 */
import type { PersistedQuery } from "@/lib/offline/persist";
import {
  groupResults,
  matchClass,
  matchHandwriting,
  matchNote,
  matchSummary,
  matchTranscript,
  type ClassRow,
  type SearchGroup,
} from "@/lib/search";

type NoteCopy = {
  id?: string;
  class_id: string;
  content: string;
  summary?: string | null;
  key_points?: unknown;
  updated_at?: string | undefined;
};
type PageCopy = {
  id: string;
  class_id: string;
  notebook_title?: string | null | undefined;
  transcript: string;
  updated_at?: string | undefined;
};
type TranscriptCopy = {
  id: string;
  class_id: string;
  title?: string | null | undefined;
  transcript?: string | null | undefined;
  created_at?: string | undefined;
};

export type DeviceLibrary = {
  classes: Map<string, ClassRow>;
  notes: NoteCopy[];
  pages: PageCopy[];
  transcripts: TranscriptCopy[];
};

const rowsOf = (v: unknown) =>
  (Array.isArray(v) ? v : []).filter((r): r is Record<string, unknown> => Boolean(r)) as never[];
const newestFirst = (a = "", b = "") => b.localeCompare(a);

/** Gathers the cached reads into one library; a newer copy of the same item wins. */
export function buildDeviceLibrary(
  reads: PersistedQuery[],
  unsynced: { classId: string; content: string }[] = [],
): DeviceLibrary {
  const classes = new Map<string, ClassRow>();
  const notes = new Map<string, NoteCopy>();
  const pages = new Map<string, PageCopy>();
  const transcripts = new Map<string, TranscriptCopy>();
  const texts = new Map<string, string>();
  let enrolled: Set<string> | null = null;

  const addNote = (n: NoteCopy) => {
    const old = notes.get(n.class_id);
    if (old && (old.updated_at ?? "") > (n.updated_at ?? "")) return;
    // Some reads leave out the key takeaways or id: keep them from the older copy.
    notes.set(n.class_id, { ...old, ...n });
  };

  // Oldest first, so later (newer) reads replace earlier ones.
  for (const { queryKey, data } of [...reads].sort((a, b) => a.updatedAt - b.updatedAt)) {
    if (!data) continue;
    const [root, key] = queryKey as [string, string];
    if (root === "my-enrollments") enrolled = new Set(rowsOf(data) as string[]);
    else if (root === "class") {
      const c = data as ClassRow;
      classes.set(c.id, c);
    } else if (root === "classes") {
      for (const c of rowsOf(data) as (ClassRow & { myNote?: NoteCopy | null })[]) {
        classes.set(c.id, c);
        if (c.myNote) addNote({ ...c.myNote, class_id: c.id });
      }
    } else if (root === "welcome-home") {
      for (const c of rowsOf((data as { classes?: unknown }).classes) as ClassRow[])
        classes.set(c.id, { ...classes.get(c.id), ...c });
    } else if (root === "my-note") addNote({ ...(data as NoteCopy), class_id: key });
    else if (root === "my-notes-library") {
      const lib = data as { classes?: unknown; notes?: unknown; transcripts?: unknown };
      for (const c of rowsOf(lib.classes) as ClassRow[])
        classes.set(c.id, { ...classes.get(c.id), ...c });
      for (const n of rowsOf(lib.notes) as NoteCopy[]) addNote(n);
      for (const t of rowsOf(lib.transcripts) as TranscriptCopy[])
        transcripts.set(t.id, { ...transcripts.get(t.id), ...t });
    } else if (root === "handwriting") {
      for (const p of rowsOf(data) as PageCopy[])
        pages.set(p.id, {
          id: p.id,
          class_id: key,
          notebook_title: p.notebook_title,
          transcript: p.transcript,
          updated_at: p.updated_at,
        });
    } else if (root === "recordings") {
      for (const t of rowsOf(data) as TranscriptCopy[])
        transcripts.set(t.id, {
          id: t.id,
          class_id: key,
          title: t.title,
          transcript: t.transcript,
          created_at: t.created_at,
        });
    } else if (root === "transcript-text" && typeof data === "string") texts.set(key, data);
  }

  for (const [id, text] of texts) {
    const t = transcripts.get(id);
    if (t && !t.transcript) t.transcript = text;
  }
  for (const n of unsynced)
    notes.set(n.classId, { ...notes.get(n.classId), class_id: n.classId, content: n.content });
  // Classes the student has left stay in older reads: leave them out, as online.
  if (enrolled) for (const id of [...classes.keys()]) if (!enrolled.has(id)) classes.delete(id);

  return {
    classes,
    notes: [...notes.values()].sort((a, b) => newestFirst(a.updated_at, b.updated_at)),
    pages: [...pages.values()].sort((a, b) => newestFirst(a.updated_at, b.updated_at)),
    transcripts: [...transcripts.values()].sort((a, b) => newestFirst(a.created_at, b.created_at)),
  };
}

export function searchDevice(lib: DeviceLibrary, query: string): SearchGroup[] {
  const { classes } = lib;
  const notes = lib.notes.map((n) => ({ ...n, id: n.id ?? n.class_id }));
  return groupResults(
    [
      ...[...classes.values()]
        .sort((a, b) => a.subject.localeCompare(b.subject))
        .map((c) => matchClass(c, query)),
      ...notes.map((n) => matchNote(n, classes, query)),
      ...notes.map((n) => matchSummary(n, classes, query)),
      ...lib.pages.map((p) => matchHandwriting(p, classes, query)),
      ...lib.transcripts.map((t) => matchTranscript(t, classes, query)),
    ].filter((r) => r !== null),
  );
}
