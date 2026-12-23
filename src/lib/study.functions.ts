/**
 * Study mode's two AI actions (REQ-2026-12-23-study-mode…): flashcards and a practice test made
 * from the signed-in student's OWN notes for a class. Both run with the student's session (RLS)
 * and return suggestions only; the browser saves what the student keeps. Both refuse while study
 * mode is off for this person.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Whether study mode is open to the signed-in person, and how often they can use its AI. */
export const getStudyAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { loadStudyAccess } = await import("./study-settings.server");
    return loadStudyAccess(context.userId);
  });

const CardsInput = z.object({ classId: z.string().uuid() });

export const makeStudyCards = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => CardsInput.parse(input))
  .handler(async ({ data, context }) => {
    const { generateCards } = await import("./study.server");
    return generateCards(context.supabase, context.userId, data.classId);
  });

const TestInput = z.object({
  classId: z.string().uuid(),
  count: z.union([z.literal(5), z.literal(10)]),
});

export const makePracticeTest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => TestInput.parse(input))
  .handler(async ({ data, context }) => {
    const { generateTest } = await import("./study.server");
    return generateTest(context.supabase, context.userId, data.classId, data.count);
  });
