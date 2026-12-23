import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isSearchable, normalizeQuery, type SearchGroup } from "@/lib/search";

const SearchInput = z.object({ query: z.string().max(1000) });

/**
 * Finds a word or phrase in the signed-in student's own classes, notes, summaries, converted
 * handwriting and transcripts. Returns short excerpts only, never whole notes. POST, so what a
 * student searches for doesn't end up in URLs or access logs.
 */
export const searchMyNotes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SearchInput.parse(input))
  .handler(async ({ data, context }): Promise<SearchGroup[]> => {
    const query = normalizeQuery(data.query);
    if (!isSearchable(query)) return [];
    try {
      const { searchOwnContent } = await import("@/lib/search.server");
      return await searchOwnContent(context.supabase, context.userId, query);
    } catch (err) {
      console.error("[search]", (err as { message?: string })?.message ?? err);
      throw new Error("Search isn't working right now. Please try again.");
    }
  });
