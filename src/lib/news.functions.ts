import { createServerFn } from "@tanstack/react-start";
import { TopicNewsInput } from "@/lib/news.schema";
import type { NewsItem } from "@/lib/news-topics";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Recent headlines (≤ 3 days, at most 10) for a news query, from Google News RSS on the
 * server, cached for 30 minutes. Signed-in only. Never throws for feed problems: an empty
 * list tells the banner to hide.
 */
export const getTopicNews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => TopicNewsInput.parse(input))
  .handler(async ({ data }): Promise<{ items: NewsItem[] }> => {
    const { getNews } = await import("./news.server");
    try {
      return { items: await getNews(data.query) };
    } catch (err) {
      console.warn(
        "[topic-news]",
        err instanceof Error ? err.message : err,
        (err as { cause?: unknown })?.cause,
      );
      return { items: [] };
    }
  });
