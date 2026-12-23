import { createServerFn } from "@tanstack/react-start";
import { PRO_REQUIRED } from "@/lib/plan-constants";
import { planFromUsage } from "@/lib/plan-usage";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { noteToPlainText } from "@/lib/note-format";
import { noteIdFor } from "@/lib/note-id";

/** Turns AI provider failures into a message a student can act on. */
function aiError(err: unknown, fallback: string): Error {
  const text =
    err instanceof Error
      ? `${err.message} ${String((err as { cause?: unknown }).cause ?? "")}`
      : String(err);
  const status =
    (err as { statusCode?: number; lastError?: { statusCode?: number } })?.lastError?.statusCode ??
    (err as { statusCode?: number })?.statusCode;
  if (status === 429 || /too many requests|rate limit|quota|resource.?exhausted/i.test(text)) {
    return new Error("The AI is busy right now (too many requests). Please try again in a minute.");
  }
  return new Error(fallback);
}

const QUOTA_LABELS = {
  summary: "AI summaries",
  handwriting: "handwriting conversions",
  slide_overview: "slide overviews",
  audio: "AI audio transcription",
} as const;

/**
 * Counts one use of an AI feature against the signed-in user's daily limit (enforced in
 * the database) and throws a friendly error when the limit is reached.
 */
async function chargeAiQuota(
  supabase: SupabaseClient<Database>,
  feature: keyof typeof QUOTA_LABELS,
) {
  const { data, error } = await supabase.rpc("consume_ai_quota", { _feature: feature });
  if (error) {
    console.error("[ai-quota]", error.message);
    throw new Error("Could not check your AI usage. Please try again.");
  }
  if (!data) {
    throw new Error(
      `You've reached today's limit for ${QUOTA_LABELS[feature]}. It resets at midnight (UTC).`,
    );
  }
}

/**
 * Counts one AI summary against the student's plan: Free has a few per week, Pro has the
 * daily fair-use limit. Throws PRO_REQUIRED when a Free student has used theirs.
 */
async function chargeSummaryQuota(supabase: SupabaseClient<Database>, userId: string) {
  const { data, error } = await supabase.rpc("consume_summary_quota");
  if (error) {
    // Plans not set up in the database yet: Free = 3 a week, counted from the usage records.
    if (error.code === "PGRST202" || error.code === "42883") {
      const plan = await planFromUsage(supabase, userId);
      if (plan.plan === "free" && plan.summariesUsedThisWeek >= plan.freeSummariesPerWeek) {
        throw new Error(
          `${PRO_REQUIRED} You've used this week's free AI summaries. Join Pro for unlimited summaries.`,
        );
      }
      return chargeAiQuota(supabase, "summary");
    }
    console.error("[summary-quota]", error.message);
    throw new Error("Could not check your AI usage. Please try again.");
  }
  if (data === "upgrade") {
    throw new Error(
      `${PRO_REQUIRED} You've used this week's free AI summaries. Join Pro for unlimited summaries.`,
    );
  }
  if (data !== "ok") {
    throw new Error("You've reached today's limit for AI summaries. It resets at midnight (UTC).");
  }
}

/** Database errors are logged, never shown: students get a short, safe message. */
function saveError(error: { code?: string; message: string }): Error {
  console.error("[saveNote]", error.code, error.message);
  if (error.code === "42501") return new Error("Enroll in this class to save notes here.");
  return new Error("Could not save your notes. Please try again.");
}

const SaveNoteInput = z.object({
  classId: z.string().uuid(),
  noteId: z.string().uuid().nullable().optional(),
  /**
   * `updated_at` of the copy the text is based on (null: no note seen yet). Pages opened before
   * this field existed don't send it and overwrite, as they always did.
   */
  baseUpdatedAt: z.string().max(64).nullable().optional(),
  content: z.string().min(1).max(500_000),
});

type SavedNote = { status: "saved"; id: string; updatedAt: string };
type ChangedNote = {
  status: "changed";
  note: { id: string; content: string; updatedAt: string } | null;
};

/**
 * Saves the typed notes, only over the copy they are based on. If the server has another one,
 * nothing is written and that copy is returned (null: the note was deleted). This also stops a
 * slow save that arrives late from replacing newer text.
 */
export const saveNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SaveNoteInput.parse(input))
  .handler(async ({ data, context }): Promise<SavedNote | ChangedNote> => {
    const { supabase, userId } = context;

    async function update(id: string, basedOn: string | null | undefined) {
      let query = supabase
        .from("notes")
        .update({ content: data.content })
        .eq("id", id)
        .eq("user_id", userId);
      if (basedOn) query = query.eq("updated_at", basedOn);
      const { data: rows, error } = await query.select("id, updated_at");
      if (error) throw saveError(error);
      const row = rows[0];
      return row ? ({ status: "saved", id: row.id, updatedAt: row.updated_at } as const) : null;
    }
    async function changed(): Promise<ChangedNote> {
      const { data: row, error } = await supabase
        .from("notes")
        .select("id, content, updated_at")
        .eq("class_id", data.classId)
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw saveError(error);
      return {
        status: "changed",
        note: row && { id: row.id, content: row.content, updatedAt: row.updated_at },
      };
    }

    const oldPage = data.baseUpdatedAt === undefined;
    if (data.noteId) {
      const saved = await update(data.noteId, data.baseUpdatedAt);
      if (saved) return saved;
      if (oldPage) throw new Error("Could not save your notes. Please try again.");
      return changed();
    }

    // The first save. Every first save of a class uses the same id, so two can't make two notes.
    for (const id of [await noteIdFor(userId, data.classId), crypto.randomUUID()]) {
      const existing = await changed();
      if (existing.note) {
        const saved = oldPage ? await update(existing.note.id, null) : null;
        return saved ?? existing;
      }
      const { data: row, error } = await supabase
        .from("notes")
        .insert({ id, class_id: data.classId, user_id: userId, content: data.content })
        .select("id, updated_at")
        .single();
      if (!error) return { status: "saved", id: row.id, updatedAt: row.updated_at };
      if (error.code !== "23505") throw saveError(error);
    }
    throw new Error("Could not save your notes. Please try again.");
  });

const SummarizeInput = z.object({ classId: z.string().uuid() });

/**
 * Summarizes the signed-in student's OWN notes for a class. Runs with the
 * student's session (RLS), so it only ever reads and writes their own note.
 */
export const summarizeMyNotes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SummarizeInput.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: klass, error: classError } = await supabase
      .from("classes")
      .select("subject, professor, code, term")
      .eq("id", data.classId)
      .single();
    if (classError || !klass) throw new Error("Class not found");

    const { data: note, error: noteError } = await supabase
      .from("notes")
      .select("id, content")
      .eq("class_id", data.classId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (noteError) {
      console.error("[summarize]", noteError.message);
      throw new Error("Could not load your notes. Please try again.");
    }

    const text = noteToPlainText(note?.content ?? "");
    if (!note || !text) throw new Error("Write and save some notes first.");
    await chargeSummaryQuota(supabase, userId);

    const { resolveTextModel } = await import("./ai-gateway.server");
    const { generateText, Output } = await import("ai");

    const schema = z.object({
      summary: z.string(),
      key_points: z.array(z.string()),
    });

    let output: z.infer<typeof schema>;
    try {
      const result = await generateText({
        model: resolveTextModel(),
        maxRetries: 1,
        output: Output.object({ schema }),
        system:
          "You turn one student's raw class notes into a comprehensive, well-organised study summary. " +
          "Cover EVERY topic, definition, formula, example and detail the student wrote; do not drop content. " +
          "Group related points under short section headings, explain each point clearly in full sentences, " +
          "fix typos and shorthand, and keep the student's own formulas and examples. " +
          "Do not add facts that are not in the notes. " +
          "Format `summary` using only this markup: lines starting with '## ' for section headings, " +
          "lines starting with '- ' for bullets, '**bold**' for key terms, and blank lines between paragraphs. " +
          "`key_points` is 4-10 short takeaways a student should remember for an exam.",
        prompt:
          `Class: ${klass.subject} (${klass.code}) — ${klass.professor}${klass.term ? ", " + klass.term : ""}\n\n` +
          `Student notes:\n${text.slice(0, 60000)}`,
      });
      output = result.output as z.infer<typeof schema>;
    } catch (err) {
      console.error("[summarizeMyNotes]", err);
      throw aiError(err, "The AI could not summarize your notes. Please try again.");
    }

    const summary_updated_at = new Date().toISOString();
    const { error: updateError } = await supabase
      .from("notes")
      .update({ summary: output.summary, key_points: output.key_points, summary_updated_at })
      .eq("id", note.id)
      .eq("user_id", userId);
    if (updateError) throw new Error(updateError.message);

    return { summary: output.summary, key_points: output.key_points, summary_updated_at };
  });

const TranscribeInput = z.object({
  imageDataUrl: z.string().startsWith("data:image/").max(12_000_000),
});

export const transcribeHandwriting = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => TranscribeInput.parse(input))
  .handler(async ({ data, context }) => {
    await chargeAiQuota(context.supabase, "handwriting");
    const { resolveTextModel } = await import("./ai-gateway.server");
    const { generateText } = await import("ai");
    const model = resolveTextModel();

    const result = await generateText({
      model,
      maxRetries: 1,

      system:
        "You transcribe handwritten class notes from an image. Return ONLY the transcribed text, " +
        "preserving line breaks, bullets, formulas and indentation. No commentary, no markdown fences. " +
        "If nothing is legible, return an empty string.",
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "Transcribe this handwriting." },
            {
              type: "file",
              data: new URL(data.imageDataUrl),
              mediaType: data.imageDataUrl.slice(5, data.imageDataUrl.indexOf(";")),
            },
          ],
        },
      ],
    }).catch((err: unknown) => {
      console.error("[transcribeHandwriting]", err);
      throw aiError(err, "Could not convert the handwriting. Please try again.");
    });

    return { text: (result.text ?? "").trim() };
  });

const AudioChunkInput = z.object({
  // ~15 s of 16 kHz mono WAV is ~650 KB as base64; stay well under the 4.5 MB request limit.
  wavDataUrl: z.string().startsWith("data:audio/wav;base64,").max(3_000_000),
  language: z.string().max(20).optional(),
  previousText: z.string().max(600).optional(),
});

/** Transcribes one short chunk of lecture audio (used when the browser has no live speech recognition). */
export const transcribeAudioChunk = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => AudioChunkInput.parse(input))
  .handler(async ({ data, context }) => {
    await chargeAiQuota(context.supabase, "audio");
    const base64 = data.wavDataUrl.slice("data:audio/wav;base64,".length);

    // Prefer Whisper (purpose-built speech-to-text) when a key is configured.
    const { resolveWhisperConfig, whisperTranscribe, WhisperError } =
      await import("./whisper.server");
    const whisper = resolveWhisperConfig();
    if (whisper) {
      try {
        const text = await whisperTranscribe(
          whisper,
          new Uint8Array(Buffer.from(base64, "base64")),
          data.language,
          data.previousText,
        );
        return { text, engine: "whisper" as const };
      } catch (err) {
        console.error("[transcribeAudioChunk:whisper]", err);
        if (err instanceof WhisperError && err.status === 429) {
          throw new Error(
            "The AI is busy right now (too many requests). Please try again in a minute.",
          );
        }
        throw new Error("Could not transcribe the audio. Please try again.");
      }
    }

    const { resolveTextModel } = await import("./ai-gateway.server");
    const { generateText } = await import("ai");

    const result = await generateText({
      model: resolveTextModel(),
      maxRetries: 1,
      system:
        "You transcribe short chunks of a university lecture recording. Return ONLY the spoken words " +
        "as plain text with normal punctuation. No commentary, no timestamps, no speaker labels, no " +
        "markdown. If there is no intelligible speech, return an empty string." +
        (data.language ? ` The lecture is in ${data.language}.` : ""),
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: data.previousText
                ? `Transcribe this audio. It continues directly after: "…${data.previousText}"`
                : "Transcribe this audio.",
            },
            { type: "file", data: base64, mediaType: "audio/wav" },
          ],
        },
      ],
    }).catch((err: unknown) => {
      console.error("[transcribeAudioChunk]", err);
      throw aiError(err, "Could not transcribe the audio. Please try again.");
    });

    return { text: (result.text ?? "").trim(), engine: "gemini" as const };
  });

const OrganizeTranscriptInput = z.object({
  // About 5 minutes of lecture per call.
  heard: z.string().max(20_000),
  liveHint: z.string().max(20_000).optional().default(""),
  previousHeading: z.string().max(200).optional(),
  language: z.string().max(20).optional(),
});

/**
 * "Improve with audio", second step: turns one part of a re-transcribed lecture into a clean,
 * organised transcript. HEARD (from re-listening to the saved audio) is the main source; the
 * live transcript only fills gaps. Never summarises or adds anything that wasn't said.
 */
export const organizeTranscriptPart = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => OrganizeTranscriptInput.parse(input))
  .handler(async ({ data, context }) => {
    const heard = data.heard.trim();
    if (!heard) return { text: "", organized: false };
    await chargeAiQuota(context.supabase, "audio");
    const { resolveTextModel } = await import("./ai-gateway.server");
    const { generateText } = await import("ai");
    const result = await generateText({
      model: resolveTextModel(),
      maxRetries: 1,
      system:
        "You clean up the transcript of part of a university lecture. You get HEARD: the words, " +
        "transcribed by listening to the recording again (the most accurate source), and LIVE: the " +
        "student's live transcript of roughly the same part (it may start or end a little earlier or " +
        "later, and has misheard words). Write the full, faithful transcript of HEARD:\n" +
        "- fix misheard or garbled words and technical terms, using LIVE and the context;\n" +
        "- where HEARD clearly skipped words that LIVE has, put them back;\n" +
        "- add punctuation and capitalisation; drop fillers (um, uh), stutters and false starts;\n" +
        "- split into paragraphs of 3-6 sentences, separated by a blank line;\n" +
        "- before each new topic, add a short heading line that starts with '## '.\n" +
        "Do NOT summarise, shorten, reorder, explain or add anything that was not said. Keep the " +
        "speaker's words and order. Output only the transcript as plain text: no other markdown, " +
        "no notes, no timestamps, no speaker labels." +
        (data.language ? ` The lecture is in ${data.language}; keep that language.` : ""),
      prompt:
        (data.previousHeading
          ? `The previous part ended under the heading "${data.previousHeading}". If this part ` +
            "continues the same topic, start without a heading.\n\n"
          : "") + `HEARD:\n${heard}\n\nLIVE:\n${data.liveHint.trim() || "(none)"}`,
    }).catch((err: unknown) => {
      console.error("[organizeTranscriptPart]", err);
      throw aiError(err, "Could not improve the transcript. Please try again.");
    });
    const text = (result.text ?? "").replace(/^```[a-z]*\n?|\n?```$/g, "").trim();
    // Guard against a reply that dropped much of the lecture: keep what was heard instead.
    const words = (t: string) => t.split(/\s+/).filter((w) => !/^#+$/.test(w)).length;
    if (words(text) < words(heard) * 0.6) return { text: heard, organized: false };
    return { text, organized: true };
  });

/** Tells the client which speech-to-text engine the server has (no secrets returned). */
export const getTranscriptionSetup = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { resolveWhisperConfig } = await import("./whisper.server");
    return { whisper: resolveWhisperConfig() !== null };
  });

// Kept short on purpose so slide overviews can't be used as a general-purpose chatbot.
const SlideOverviewInput = z.object({
  headline: z
    .string()
    .trim()
    .min(1)
    .max(1000)
    .transform((s) => s.slice(0, 200)),
  slideText: z
    .string()
    .max(10_000)
    .optional()
    .default("")
    .transform((s) => s.slice(0, 1500)),
});

export const slideOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SlideOverviewInput.parse(input))
  .handler(async ({ data, context }) => {
    await chargeAiQuota(context.supabase, "slide_overview");
    const { resolveTextModel } = await import("./ai-gateway.server");
    const { generateText } = await import("ai");
    const result = await generateText({
      model: resolveTextModel(),
      system:
        "You help a university student follow a lecture. Given a slide headline (and optionally the slide's text), " +
        "write a short, plain-language overview of the topic: 2-3 sentences, then up to 3 short bullet points with key ideas. " +
        "Under 110 words. Plain text only, bullets start with '• '. No headings, no markdown symbols.",
      prompt: `Slide headline: ${data.headline}\n\nSlide text:\n${data.slideText || "(none)"}`,
    }).catch((err: unknown) => {
      console.error("[slideOverview]", err);
      throw aiError(err, "Could not create an overview right now.");
    });
    return { text: (result.text ?? "").trim() };
  });
