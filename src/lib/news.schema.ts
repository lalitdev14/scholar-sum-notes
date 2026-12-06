import { z } from "zod";

/** Input of getTopicNews: a news search query (1–120 characters after trimming, one line). */
export const TopicNewsInput = z.object({
  query: z
    .string()
    .trim()
    .min(1)
    .max(120)
    // eslint-disable-next-line no-control-regex
    .regex(/^[^\u0000-\u001f\u007f<>]+$/),
});
