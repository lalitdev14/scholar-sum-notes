/**
 * Note version history (REQ-2026-12-23-note-version-history), pure logic. The versions are kept
 * by a database trigger (supabase/migrations/20261223130000_note_versions.sql).
 */
import { isHtmlNote } from "@/lib/note-format";

export type NoteVersion = {
  id: string;
  /** When this text was last saved as the note. */
  saved_at: string;
  words: number;
};

const BLOCK_TAGS =
  /<\/?(p|h[1-6]|ul|ol|li|blockquote|pre|hr|br|div|table|thead|tbody|tr|th|td)(\s[^>]*)?\/?>/gi;

/**
 * A note's text without the editor's tags, on one line. Same rules as note_visible_text() in
 * the migration, so the current note's word count compares with the stored ones.
 */
export function visibleNoteText(content: string): string {
  const text = isHtmlNote(content)
    ? content.replace(BLOCK_TAGS, " ").replace(/<[^>]+>/g, "")
    : content;
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function countNoteWords(content: string): number {
  const text = visibleNoteText(content);
  return text ? text.split(" ").length : 0;
}

export function wordsLabel(words: number): string {
  return `${words.toLocaleString("en-US")} word${words === 1 ? "" : "s"}`;
}

/** "+12 words", "−1 word" or "Same length", compared with the version before it. */
export function wordChangeLabel(words: number, previous: number): string {
  const diff = words - previous;
  if (diff === 0) return "Same length";
  return `${diff > 0 ? "+" : "−"}${wordsLabel(Math.abs(diff))}`;
}

/** Adds each version's change from the next older one (newest first; null for the oldest). */
export function withWordChanges<T extends { words: number }>(
  versions: readonly T[],
): (T & { change: string | null })[] {
  return versions.map((v, i) => {
    const older = versions[i + 1];
    return { ...v, change: older ? wordChangeLabel(v.words, older.words) : null };
  });
}

/** The versions table isn't in the database yet (migration not applied). */
export function isHistoryMissing(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "PGRST205" || code === "42P01";
}
