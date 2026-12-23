/**
 * Pure rules for flashcard and practice-test content (REQ-2026-12-23-study-mode…): limits,
 * checking what the AI returned, and finding near-duplicate cards. AI output is untrusted:
 * anything malformed is dropped, never shown.
 */
import { z } from "zod";

export const FRONT_MAX = 500;
export const BACK_MAX = 2000;
export const MAX_NEW_CARDS = 20;
export const TEST_SIZES = [5, 10] as const;
/** Most characters of notes sent to the AI in one request. */
export const STUDY_NOTES_MAX_CHARS = 40_000;

export const NO_NOTES = "Write and save some notes first.";

export type CardText = { front: string; back: string };
export type TestQuestion = {
  question: string;
  options: [string, string, string, string];
  answer: number;
  explanation: string;
};

/** Text the database accepts: no control characters (a NUL is refused), trimmed. */
const cleanText = z.string().transform((s) =>
  s
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .trim(),
);

const CardSchema = z.object({
  question: cleanText.pipe(z.string().min(1).max(FRONT_MAX)),
  answer: cleanText.pipe(z.string().min(1).max(BACK_MAX)),
});

const QuestionSchema = z.object({
  question: cleanText.pipe(z.string().min(1).max(1000)),
  options: z.array(cleanText.pipe(z.string().min(1).max(500))).length(4),
  answer_index: z.number().int().min(0).max(3),
  explanation: cleanText.pipe(z.string().min(1).max(1500)),
});

function listIn(output: unknown, key: string): unknown[] {
  const list = output && typeof output === "object" ? (output as Record<string, unknown>)[key] : [];
  return Array.isArray(list) ? list : [];
}

/** The usable cards in an AI answer, at most 20 (bad ones are dropped). */
export function parseAiCards(output: unknown): CardText[] {
  return listIn(output, "cards").flatMap((raw) => {
    const r = CardSchema.safeParse(raw);
    return r.success ? [{ front: r.data.question, back: r.data.answer }] : [];
  });
}

/**
 * Same text apart from spacing, emphasis marks, closing punctuation and ordinary capital
 * letters. Case inside short symbols stays ("Aa" and "AA" are different genotypes).
 */
function textKey(text: string): string {
  return text
    .normalize("NFC")
    .replace(/\*\*|__|`|\$/g, "")
    .replace(/(?<!\p{L})\p{Lu}\p{Ll}{2,}(?!\p{L})/gu, (w) => w.toLowerCase())
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\s?.:;,]+$/, "");
}

/** `text` cut to `max` characters, never through the middle of an emoji. */
function clip(text: string, max: number): string {
  return text
    .slice(0, max)
    .replace(/[\ud800-\udbff]$/, "")
    .trim();
}

const OPTION_LETTER = /^\(?[a-d][).:]\s+/i;

/** The usable questions in an AI answer, at most `max`, each asked once. */
export function parseAiQuestions(output: unknown, max: number): TestQuestion[] {
  const seen = new Set<string>();
  const out: TestQuestion[] = [];
  for (const raw of listIn(output, "questions")) {
    if (out.length >= max) break;
    const r = QuestionSchema.safeParse(raw);
    if (!r.success) continue;
    let options = r.data.options;
    // "A) …" labels: the app shows its own.
    if (options.every((o) => OPTION_LETTER.test(o)))
      options = options.map((o) => o.replace(OPTION_LETTER, "").trim());
    if (options.some((o) => !o) || new Set(options.map(textKey)).size !== 4) continue;
    const key = textKey(r.data.question);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      question: r.data.question,
      options: options as TestQuestion["options"],
      answer: r.data.answer_index,
      explanation: r.data.explanation,
    });
  }
  return out;
}

/** Puts the options in a random order (models favour some positions), keeping the answer right. */
export function shuffleOptions(q: TestQuestion, random: () => number = Math.random): TestQuestion {
  const order = [0, 1, 2, 3];
  for (let i = 3; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return {
    ...q,
    options: order.map((i) => q.options[i]) as TestQuestion["options"],
    answer: order.indexOf(q.answer),
  };
}

/** A missed question as a flashcard: the right option, then why. */
export function cardFromQuestion(q: TestQuestion): CardText {
  return {
    front: clip(q.question, FRONT_MAX),
    back: clip(`${q.options[q.answer]}\n\n${q.explanation}`, BACK_MAX),
  };
}

/* ---------- near-duplicates ---------- */

const FILLER = new Set(
  (
    "a an the of in on for to and or is are was were be do does did what which who how why when " +
    "where define explain describe name state give mean meaning means definition it its this that by with as"
  ).split(" "),
);

type Tokens = { words: Set<string>; exact: string };

function tokens(text: string): Tokens {
  const parts =
    textKey(text)
      .toLowerCase()
      // "worst-case" = "worst case", but keep "x - 1" and "-1".
      .replace(/(\p{L})-(?=\p{L}{2})/gu, "$1 ")
      .match(/\p{L}+|\p{N}+|[+\-=<>^*/≤≥≠]/gu) ?? [];
  const words = new Set<string>();
  const exact = new Set<string>();
  for (const p of parts) {
    if (FILLER.has(p)) continue;
    // Numbers, symbols and single letters carry the meaning ("2^3" is not "2^4").
    if (/^\p{L}{2,}$/u.test(p)) words.add(p);
    else exact.add(p);
  }
  return { words, exact: [...exact].sort().join(" ") };
}

function overlap(a: Set<string>, b: Set<string>): number {
  if (!a.size && !b.size) return 1;
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return both / (a.size + b.size - both);
}

/**
 * True when two cards ask the same thing: the same question, or nearly the same words in both
 * the question and the answer. Questions that differ in a number, a symbol or their answer
 * ("BFS" / "DFS") are different cards.
 */
export function isNearDuplicate(a: CardText, b: CardText): boolean {
  if (textKey(a.front) === textKey(b.front)) return true;
  const fa = tokens(a.front);
  const fb = tokens(b.front);
  if (fa.exact !== fb.exact || overlap(fa.words, fb.words) < 0.7) return false;
  const ba = tokens(a.back);
  const bb = tokens(b.back);
  return ba.exact === bb.exact && overlap(ba.words, bb.words) >= 0.5;
}

/** `cards` without those that repeat an existing card or an earlier one in the list. */
export function dropNearDuplicates<T extends CardText>(
  cards: readonly T[],
  existing: readonly CardText[],
): T[] {
  const kept: T[] = [];
  for (const c of cards) {
    if (existing.some((e) => isNearDuplicate(c, e)) || kept.some((k) => isNearDuplicate(c, k)))
      continue;
    kept.push(c);
  }
  return kept;
}

/* ---------- notes sent to the AI ---------- */

/**
 * Notes cut to `max` characters. Long notes are sampled evenly from start to end (in blocks,
 * in order), so cards cover the whole class and not just its first weeks.
 */
export function fitNotes(
  text: string,
  max = STUDY_NOTES_MAX_CHARS,
): { text: string; cut: boolean } {
  const tidy = text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (tidy.length <= max) return { text: tidy, cut: false };
  const gap = "\n…\n";
  const blocks = Math.max(1, Math.min(10, Math.floor(max / 500)));
  const size = Math.floor((max - gap.length * (blocks - 1)) / blocks);
  const step = blocks > 1 ? (tidy.length - size) / (blocks - 1) : 0;
  const parts = Array.from({ length: blocks }, (_, i) => {
    const from = Math.floor(i * step);
    return tidy.slice(from, from + size).trim();
  });
  return { text: parts.join(gap), cut: true };
}
