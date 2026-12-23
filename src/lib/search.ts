/**
 * Search across a student's own notes (REQ-2026-12-23-search-across-all-my-notes): the parts
 * shared by the server search and the offline search on the device. No I/O here.
 *
 * Matching is on the words a student sees, not on stored markup. The database filter built here
 * only narrows down candidates; matching the visible text decides what is a result.
 */
import { decodeEntities, toEditorHtml } from "@/lib/note-format";
import { CLASS_TABS, type ClassTab } from "@/lib/class-tab";

export { CLASS_TABS, type ClassTab };

export const MIN_QUERY = 2;
export const MAX_QUERY = 100;
/** Results shown per group. */
export const GROUP_CAP = 5;

export const SEARCH_KINDS = ["class", "note", "summary", "handwriting", "transcript"] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export const GROUP_LABELS: Record<SearchKind, string> = {
  class: "Classes",
  note: "Notes",
  summary: "Summaries",
  handwriting: "Handwriting",
  transcript: "Transcripts",
};

/** The class page tab where a result can be read (classes open on their default tab). */
export const TAB_FOR_KIND: Record<SearchKind, ClassTab | undefined> = {
  class: undefined,
  note: "type",
  summary: "summary",
  handwriting: "write",
  transcript: "record",
};

/** [start, end) offsets into the text. */
export type Range = [number, number];
/** Plain text with the matching parts marked. Always rendered as text, never as HTML. */
export type Marked = { text: string; ranges: Range[] };

export type SearchResult = {
  kind: SearchKind;
  id: string;
  classId: string;
  /** Class name; for other kinds, where the match was found. */
  className: string;
  /** Marked subject (classes) or notebook / transcript title, when there is one. */
  title: Marked | null;
  excerpt: Marked | null;
};
export type SearchGroup = { kind: SearchKind; results: SearchResult[]; more: boolean };

/* ------------------------------------------------------------------ text */

/** One line of plain text: composed accents, single spaces. */
export function cleanText(text: string): string {
  return text.normalize("NFC").replace(/\s+/g, " ").trim();
}

/** What the student typed, ready to match (length-capped on a whole character). */
export function normalizeQuery(raw: string): string {
  const q = cleanText(raw);
  return q.length > MAX_QUERY ? [...q].slice(0, MAX_QUERY).join("").trim() : q;
}

export function isSearchable(query: string): boolean {
  return [...query].length >= MIN_QUERY;
}

const BLOCK_TAG =
  /<\/?(?:p|h[1-6]|ul|ol|li|blockquote|pre|div|hr|br|table|tr|td|th)(?=[\s/>])(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
const ANY_TAG = /<\/?[a-z](?:"[^"]*"|'[^']*'|[^'">])*>/gi;

/** The words visible in a stored note or AI summary (editor HTML or the older markup). */
export function visibleText(stored: string): string {
  if (!stored) return "";
  const text = toEditorHtml(stored).replace(BLOCK_TAG, " ").replace(ANY_TAG, "");
  return cleanText(decodeEntities(text));
}

/** The words visible in a transcript or converted handwriting ("## " marks a heading). */
export function visiblePlainText(stored: string): string {
  return cleanText(stored.replace(/^[ \t]*#{1,3}[ \t]+/gm, ""));
}

/**
 * Case-insensitive form with the SAME length as the input, so offsets carry over. Also treats
 * curly and straight quotes as equal, and both forms of the Greek small sigma.
 */
function fold(text: string): string {
  return text
    .replace(/\u0130/g, "i") // the only letter whose lower case is longer
    .toLowerCase()
    .replace(/\u03c2/g, "\u03c3")
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"');
}

/** Every non-overlapping place where `query` occurs in `text` (at most `max`). */
export function findRanges(text: string, query: string, max = 20): Range[] {
  const needle = fold(query);
  if (!needle) return [];
  const hay = fold(text);
  const out: Range[] = [];
  for (let at = hay.indexOf(needle); at >= 0 && out.length < max;) {
    out.push([at, at + needle.length]);
    at = hay.indexOf(needle, at + needle.length);
  }
  return out;
}

/** Offsets where a visible character starts (never inside an emoji or an accented letter). */
function characterStarts(text: string): number[] {
  const starts: number[] = [];
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    for (const s of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text))
      starts.push(s.index);
  } else {
    let at = 0;
    for (const ch of text) {
      if (at === 0 || !/\p{M}|\u200d|\ufe0f/u.test(ch)) starts.push(at);
      at += ch.length;
    }
  }
  starts.push(text.length);
  return starts;
}

const before = (starts: number[], at: number) => starts.filter((s) => s <= at).at(-1) ?? 0;
const after = (starts: number[], at: number) => starts.find((s) => s >= at) ?? starts.at(-1) ?? 0;

/** Marks every match in a short text (a title). */
export function markAll(text: string, query: string): Marked {
  const found = findRanges(text, query);
  if (!found.length) return { text, ranges: [] };
  const starts = characterStarts(text);
  const ranges: Range[] = [];
  for (const [s, e] of found) {
    const next: Range = [before(starts, s), after(starts, e)];
    const last = ranges.at(-1);
    if (last && next[0] < last[1]) last[1] = Math.max(last[1], next[1]);
    else ranges.push(next);
  }
  return { text, ranges };
}

const LEAD = 36;
const TAIL = 110;
const SLACK = 24;

/** A short piece of `text` around the first match, or null when there is no match. */
export function makeExcerpt(text: string, query: string): Marked | null {
  const first = findRanges(text, query, 1)[0];
  if (!first) return null;
  // Only the neighbourhood of the match is examined, however long the note is.
  const from = Math.max(0, first[0] - LEAD - SLACK);
  const to = Math.min(text.length, first[1] + TAIL + SLACK);
  const near = text.slice(from, to);
  const starts = characterStarts(near);
  const [ms, me] = [first[0] - from, first[1] - from];

  let start = 0;
  if (first[0] > LEAD) {
    // Start on a word when one begins close by, else on a whole character.
    const wanted = ms - LEAD;
    const space = near.lastIndexOf(" ", wanted);
    start = space >= 0 && wanted - space <= SLACK ? space + 1 : before(starts, wanted);
    if (start === 0 && from > 0) start = starts[1] ?? 0;
    start = Math.min(start, before(starts, ms));
  }
  let end = near.length;
  if (first[1] + TAIL < text.length) {
    const wanted = me + TAIL;
    const space = near.indexOf(" ", wanted);
    end = space >= 0 ? space : before(starts, wanted);
    end = Math.max(end, after(starts, me));
  }
  const cut =
    (from + start > 0 ? "…" : "") +
    near.slice(start, end).trim() +
    (from + end < text.length ? "…" : "");
  return markAll(cut, query);
}

/* ------------------------------------------------------------------ database filter */

/**
 * LIKE pattern for the typed text, every character taken literally. `loose` allows markup between
 * any two characters ("mito<strong>chondria</strong>", "&amp;"), for columns that hold markup.
 * Where a character can be stored in several ways a wildcard is used: too many candidates are
 * fine (the visible text decides), a missed one is not.
 */
export function likePattern(query: string, loose = false): string {
  const parts = [...query].map((ch) => {
    if (/\s/.test(ch)) return "%";
    if (loose && /[<>"'*\u2018\u2019\u201c\u201d]/.test(ch)) return "%";
    if (/["'\u2018\u2019\u02bc\u201c\u201d\u03a3\u03c2\u03c3]/.test(ch)) return "_";
    // PostgREST turns every * into % and offers no escape for it.
    if (ch === "*") return "_";
    return /[\\%_]/.test(ch) ? `\\${ch}` : ch;
  });
  return `%${parts.join(loose ? "%" : "")}%`;
}

/** A value for PostgREST's or=(…) list, quoted so commas, quotes and brackets are plain text. */
export function quoteFilterValue(value: string): string {
  return `"${value.replace(/[\\"]/g, "\\$&")}"`;
}

/** The or=(…) filter: any of `columns` contains the typed text (accents composed or not). */
export function searchFilter(columns: string[], query: string, loose = false): string {
  const forms = [...new Set([query.normalize("NFC"), query.normalize("NFD")])];
  return columns
    .flatMap((c) => forms.map((f) => `${c}.ilike.${quoteFilterValue(likePattern(f, loose))}`))
    .join(",");
}

/* ------------------------------------------------------------------ results */

export type ClassRow = {
  id: string;
  subject: string;
  code?: string | null;
  professor?: string | null;
  term?: string | null;
};

export function classLabel(c: ClassRow): string {
  return c.code ? `${c.code} · ${c.subject}` : c.subject;
}

export function matchClass(c: ClassRow, query: string): SearchResult | null {
  const subject = markAll(cleanText(c.subject), query);
  const details = [c.code, c.professor, c.term].map((v) => cleanText(v ?? "")).filter(Boolean);
  const hit = subject.ranges.length > 0 || details.some((d) => findRanges(d, query, 1).length > 0);
  if (!hit) return null;
  return {
    kind: "class",
    id: c.id,
    classId: c.id,
    className: classLabel(c),
    title: subject,
    excerpt: details.length ? markAll(details.join(" · "), query) : null,
  };
}

/** A result for a piece of the student's own text, or null when neither title nor text match. */
export function matchText(
  item: {
    kind: SearchKind;
    id: string;
    klass: ClassRow;
    title?: string | null | undefined;
    text: string;
  },
  query: string,
): SearchResult | null {
  const title = item.title ? markAll(cleanText(item.title), query) : null;
  const excerpt = makeExcerpt(item.text, query);
  if (!excerpt && !title?.ranges.length) return null;
  return {
    kind: item.kind,
    id: item.id,
    classId: item.klass.id,
    className: classLabel(item.klass),
    title,
    excerpt,
  };
}

/* One matcher per kind, used by both the server and the offline search. */

type Classes = Map<string, ClassRow>;

export function matchNote(
  n: { id: string; class_id: string; content: string },
  classes: Classes,
  query: string,
): SearchResult | null {
  const klass = classes.get(n.class_id);
  if (!klass) return null;
  return matchText({ kind: "note", id: n.id, klass, text: visibleText(n.content) }, query);
}

export function matchSummary(
  n: { id: string; class_id: string; summary?: string | null; key_points?: unknown },
  classes: Classes,
  query: string,
): SearchResult | null {
  const klass = classes.get(n.class_id);
  // The Summary tab shows nothing (not even key takeaways) without a summary.
  if (!klass || !n.summary?.trim()) return null;
  const points = Array.isArray(n.key_points)
    ? n.key_points.filter((p) => typeof p === "string")
    : [];
  for (const text of [visibleText(n.summary), ...points.map(cleanText)]) {
    const hit = matchText({ kind: "summary", id: n.id, klass, text }, query);
    if (hit) return hit;
  }
  return null;
}

/** Only pages whose handwriting was converted to text (notebook names alone aren't results). */
export function matchHandwriting(
  p: {
    id: string;
    class_id: string;
    notebook_title?: string | null | undefined;
    transcript?: string | null | undefined;
  },
  classes: Classes,
  query: string,
): SearchResult | null {
  const klass = classes.get(p.class_id);
  if (!klass || !p.transcript) return null;
  const text = visiblePlainText(p.transcript);
  const hit = matchText(
    { kind: "handwriting", id: p.id, klass, title: p.notebook_title, text },
    query,
  );
  return hit?.excerpt ? hit : null;
}

export function matchTranscript(
  t: {
    id: string;
    class_id: string;
    title?: string | null | undefined;
    transcript?: string | null | undefined;
  },
  classes: Classes,
  query: string,
): SearchResult | null {
  const klass = classes.get(t.class_id);
  if (!klass) return null;
  const text = visiblePlainText(t.transcript ?? "");
  return matchText({ kind: "transcript", id: t.id, klass, title: t.title, text }, query);
}

/** Groups in display order, capped, without empty ones. */
export function groupResults(results: SearchResult[], cap = GROUP_CAP): SearchGroup[] {
  return SEARCH_KINDS.flatMap((kind) => {
    const all = results.filter((r) => r.kind === kind);
    return all.length ? [{ kind, results: all.slice(0, cap), more: all.length > cap }] : [];
  });
}
