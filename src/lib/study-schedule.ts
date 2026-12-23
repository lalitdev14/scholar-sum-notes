/**
 * Flashcard scheduler (REQ-2026-12-23-study-mode…, AC-5): SM-2 style, in whole local days.
 *
 * SM-2 rather than FSRS because it needs no per-student training data, can be explained on one
 * page and uses only integer arithmetic, so the database can run exactly the same rules:
 * `apply_study_review()` in supabase/migrations/20261223120000_study_mode.sql is the copy that
 * decides a card's stored schedule. Keep the two in sync (a test compares them).
 *
 *  - Again: due again today (it comes back in the same session). A card that was already
 *    learned also loses 0.2 ease; the ease never drops below 1.3.
 *  - First success: Hard 1 day, Good 2 days, Easy 4 days.
 *  - Later successes: Hard ×1.2, Good ×ease, Easy ×ease×1.3, always at least a day more than
 *    the button before it, at most 180 days.
 *  - A success on a card that isn't due yet changes nothing, so the same card rated on two
 *    devices on one day counts once.
 */
import { addIsoDays, isoToday } from "@/lib/academic-calendar";

export const RATINGS = { again: 1, hard: 2, good: 3, easy: 4 } as const;
export type Rating = 1 | 2 | 3 | 4;

/** Ease is kept in thousandths (2500 = ×2.5). */
export const EASE_START = 2500;
export const EASE_MIN = 1300;
export const EASE_MAX = 3000;
export const INTERVAL_MAX_DAYS = 180;

export type Schedule = {
  reps: number;
  lapses: number;
  ease: number;
  interval_days: number;
  /** Local date ("YYYY-MM-DD") the card is next due; null = never reviewed. */
  due_on: string | null;
};

export const NEW_SCHEDULE: Schedule = {
  reps: 0,
  lapses: 0,
  ease: EASE_START,
  interval_days: 0,
  due_on: null,
};

/** The student's date now, in the time zone of their device (or `tz`). */
export function localDay(now: Date = new Date(), tz?: string): string {
  return isoToday(now, tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
}

export function isDue(s: Pick<Schedule, "due_on">, today: string): boolean {
  return s.due_on === null || s.due_on <= today;
}

/** Whole days from `today` until the card is due (0 = due now). */
export function daysUntilDue(s: Pick<Schedule, "due_on">, today: string): number {
  if (s.due_on === null) return 0;
  return Math.max(0, Math.round((Date.parse(s.due_on) - Date.parse(today)) / 86_400_000));
}

function successInterval(s: Schedule, rating: Rating): number {
  if (s.reps === 0) return rating === 2 ? 1 : rating === 3 ? 2 : 4;
  const i = s.interval_days;
  const hard = Math.max(i + 1, Math.floor((i * 12 + 5) / 10));
  const good = Math.max(hard + 1, Math.floor((i * s.ease + 500) / 1000));
  const easy = Math.max(good + 1, Math.floor((i * s.ease * 13 + 5000) / 10000));
  return Math.min(INTERVAL_MAX_DAYS, rating === 2 ? hard : rating === 3 ? good : easy);
}

/** The card's schedule after one rating given on local date `day`. */
export function applyRating<T extends Schedule>(card: T, rating: Rating, day: string): T {
  if (rating === 1) {
    const learned = card.reps > 0;
    return {
      ...card,
      reps: 0,
      lapses: card.lapses + (learned ? 1 : 0),
      ease: learned ? Math.max(EASE_MIN, card.ease - 200) : card.ease,
      interval_days: 0,
      due_on: day,
    };
  }
  if (!isDue(card, day)) return card;
  const interval = successInterval(card, rating);
  const change = rating === 2 ? -150 : rating === 4 ? 150 : 0;
  return {
    ...card,
    reps: card.reps + 1,
    ease: Math.min(EASE_MAX, Math.max(EASE_MIN, card.ease + change)),
    interval_days: interval,
    due_on: addIsoDays(day, interval),
  };
}

export type ReviewEvent = { id: string; rating: Rating; reviewed_at: string; review_day: string };

/** Reviews in the order they were made: the same result whatever order they arrive in. */
export function replayReviews(reviews: readonly ReviewEvent[]): Schedule {
  return [...reviews]
    .sort(
      (a, b) =>
        Date.parse(a.reviewed_at) - Date.parse(b.reviewed_at) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )
    .reduce((s, r) => applyRating(s, r.rating, r.review_day), NEW_SCHEDULE);
}

/** Days until the next review for each button (0 = again in this session). */
export function previewDays(card: Schedule, today: string): Record<Rating, number> {
  const days = (r: Rating) => daysUntilDue(applyRating(card, r, today), today);
  return { 1: days(1), 2: days(2), 3: days(3), 4: days(4) };
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/** "Now", "1 day", "12 days", "3 weeks", "2 months". */
export function intervalLabel(days: number): string {
  if (days <= 0) return "Now";
  if (days < 21) return plural(days, "day");
  if (days < 60) return plural(Math.round(days / 7), "week");
  return plural(Math.round(days / 30), "month");
}

/** "today", "tomorrow", "in 12 days". */
export function dueLabel(days: number): string {
  return days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${intervalLabel(days)}`;
}

/* ---------- one review session ---------- */

/** After "Again" the card comes back once this many other cards have been shown. */
const AGAIN_GAP = 3;

/** The cards still to show after rating the first one. */
export function advanceQueue(queue: readonly string[], rating: Rating): string[] {
  const [current, ...rest] = queue;
  if (current === undefined || rating !== 1) return rest;
  rest.splice(Math.min(AGAIN_GAP, rest.length), 0, current);
  return rest;
}

/** Due cards in the order to study them: longest overdue first, then new cards as added. */
export function sessionOrder<T extends Schedule & { id: string; created_at: string }>(
  cards: readonly T[],
  today: string,
): T[] {
  return cards
    .filter((c) => isDue(c, today))
    .sort((a, b) => {
      if (a.due_on !== b.due_on) {
        if (a.due_on === null) return 1;
        if (b.due_on === null) return -1;
        return a.due_on < b.due_on ? -1 : 1;
      }
      return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;
    });
}
