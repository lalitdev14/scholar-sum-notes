// Server only: searches the signed-in student's own notes. Called from search.functions.ts with
// the student's own database client, so row-level security applies; every query also filters by
// their user id because reviewer and admin accounts may read more than their own rows.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  GROUP_CAP,
  groupResults,
  matchClass,
  matchHandwriting,
  matchNote,
  matchSummary,
  matchTranscript,
  searchFilter,
  type ClassRow,
  type SearchGroup,
  type SearchResult,
} from "@/lib/search";

const MAX_CLASSES = 100;
/** Candidates read at a time from tables with many rows per class, and how often. */
const PAGE = 20;
const MAX_PAGES = 5;

type PageResult<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

/** Reads candidates newest first until one more than the cap matches (or there are no more). */
async function collect<T>(
  read: (from: number, to: number) => PageResult<T>,
  match: (row: T) => SearchResult | null,
): Promise<SearchResult[]> {
  const found: SearchResult[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await read(page * PAGE, (page + 1) * PAGE - 1);
    if (error) throw error;
    for (const row of data ?? []) {
      const hit = match(row);
      if (hit) found.push(hit);
      if (found.length > GROUP_CAP) return found;
    }
    if ((data?.length ?? 0) < PAGE) break;
  }
  return found;
}

export async function searchOwnContent(
  supabase: SupabaseClient<Database>,
  userId: string,
  query: string,
): Promise<SearchGroup[]> {
  const { data: enrolled, error: enrolledError } = await supabase
    .from("enrollments")
    .select("class_id")
    .eq("user_id", userId)
    .limit(MAX_CLASSES);
  if (enrolledError) throw enrolledError;
  const enrolledIds = (enrolled ?? []).map((e) => e.class_id);
  if (!enrolledIds.length) return [];

  const { data: classRows, error: classError } = await supabase
    .from("classes")
    .select("id, subject, code, professor, term")
    .in("id", enrolledIds)
    .order("subject");
  if (classError) throw classError;
  const classes = new Map<string, ClassRow>((classRows ?? []).map((c) => [c.id, c]));
  const ids = [...classes.keys()];
  if (!ids.length) return [];

  const [summaries, contents, handwriting, transcripts] = await Promise.all([
    // One short row per class, so read them all: this finds key takeaways (JSON) too, and tells
    // which note the class page shows if a class ever has more than one.
    supabase
      .from("notes")
      .select("id, class_id, summary, key_points")
      .eq("user_id", userId)
      .in("class_id", ids)
      .order("created_at", { ascending: false }),
    supabase
      .from("notes")
      .select("id, class_id, content")
      .eq("user_id", userId)
      .in("class_id", ids)
      .or(searchFilter(["content"], query, true))
      .order("updated_at", { ascending: false }),
    collect(
      (from, to) =>
        supabase
          .from("handwriting_pages")
          .select("id, class_id, notebook_title, transcript")
          .eq("user_id", userId)
          .in("class_id", ids)
          .or(searchFilter(["transcript"], query))
          .order("updated_at", { ascending: false })
          .order("id")
          .range(from, to),
      (row) => matchHandwriting(row, classes, query),
    ),
    collect(
      (from, to) =>
        supabase
          .from("audio_transcripts")
          .select("id, class_id, title, transcript")
          .eq("user_id", userId)
          .in("class_id", ids)
          .or(searchFilter(["title", "transcript"], query))
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      (row) => matchTranscript(row, classes, query),
    ),
  ]);
  if (summaries.error) throw summaries.error;
  if (contents.error) throw contents.error;

  const shown = new Map<string, NonNullable<typeof summaries.data>[number]>();
  for (const n of summaries.data ?? []) if (!shown.has(n.class_id)) shown.set(n.class_id, n);

  const results: (SearchResult | null)[] = [
    ...[...classes.values()].map((c) => matchClass(c, query)),
    ...(contents.data ?? [])
      .filter((n) => shown.get(n.class_id)?.id === n.id)
      .map((n) => matchNote(n, classes, query)),
    ...[...shown.values()].map((n) => matchSummary(n, classes, query)),
    ...handwriting,
    ...transcripts,
  ];
  return groupResults(results.filter((r) => r !== null));
}
