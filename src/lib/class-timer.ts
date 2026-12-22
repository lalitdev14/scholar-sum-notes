/**
 * State of the class timer in the class page header: the current time plus how much of this
 * class is left (during a meeting) or when it meets next. Pure (the current time is passed in)
 * so it can be unit-tested; reuses the next-lecture logic (term dates, skipped dates, New York
 * time and daylight-saving changes).
 */

import {
  findNextLecture,
  formatLectureTime,
  NYU_TIME_ZONE,
  type ScheduledClass,
} from "@/lib/next-lecture";
import type { AcademicCalendar } from "@/lib/academic-calendar";

/** The last this many seconds of a class get the accent colour. */
export const LAST_MINUTES_SECONDS = 5 * 60;

export type ClassTimerState =
  /** No saved times for this class. */
  | { kind: "none" }
  /** Saved times, but no meeting left this term. */
  | { kind: "ended" }
  | {
      kind: "during";
      start: Date;
      end: Date;
      /** Whole seconds left (rounded up). */
      remaining: number;
      /** Elapsed ÷ duration, 0…1. */
      progress: number;
      /** In the last 5 minutes. */
      lastMinutes: boolean;
      /** "43 min left" / "45 s left". */
      label: string;
      /** Minute-level wording for screen readers ("43 minutes left in class"). */
      spoken: string;
    }
  | {
      kind: "before";
      start: Date;
      end: Date;
      /** Whole seconds until the start (rounded up). */
      until: number;
      /** Starts within the hour. */
      soon: boolean;
      /** "Mon 4:55 pm" / "Mon, Dec 7 · 4:55 pm" (New York time). */
      when: string;
      /** "Starts in 23 min" / "Next: Mon 4:55 pm · in 2 d 1 h". */
      label: string;
      spoken: string;
    };

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/** "2 d 1 h" / "5 h 12 min" / "23 min" (rounded up to the minute). */
export function shortDuration(totalSeconds: number): string {
  const mins = Math.max(1, Math.ceil(totalSeconds / 60));
  const d = Math.floor(mins / 1440);
  const h = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  if (d) return h ? `${d} d ${h} h` : `${d} d`;
  if (h) return m ? `${h} h ${m} min` : `${h} h`;
  return `${m} min`;
}

/** "2 days 1 hour" / "5 hours 12 minutes" / "23 minutes", for screen readers. */
function spokenDuration(totalSeconds: number): string {
  const mins = Math.max(1, Math.ceil(totalSeconds / 60));
  const d = Math.floor(mins / 1440);
  const h = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  if (d) return [plural(d, "day"), h && plural(h, "hour")].filter(Boolean).join(" ");
  return [h && plural(h, "hour"), m && plural(m, "minute")].filter(Boolean).join(" ");
}

/** Timer state for one class at `now`. `item` is null when the class has no saved times. */
export function classTimerState(
  item: ScheduledClass | null,
  now: Date,
  tz = NYU_TIME_ZONE,
  calendar?: AcademicCalendar | null,
): ClassTimerState {
  if (!item || !item.meetings.length) return { kind: "none" };
  const next = findNextLecture([item], now, tz, calendar);
  if (!next) return { kind: "ended" };
  const { start, end } = next;
  if (next.status === "now") {
    const remaining = Math.max(0, Math.ceil((end.getTime() - now.getTime()) / 1000));
    const duration = end.getTime() - start.getTime();
    const progress =
      duration > 0 ? Math.min(1, Math.max(0, (now.getTime() - start.getTime()) / duration)) : 0;
    const finalMinute = remaining < 60;
    return {
      kind: "during",
      start,
      end,
      remaining,
      progress,
      lastMinutes: remaining <= LAST_MINUTES_SECONDS,
      label: finalMinute ? `${remaining} s left` : `${Math.ceil(remaining / 60)} min left`,
      spoken: finalMinute
        ? "Less than a minute left in class"
        : `${plural(Math.ceil(remaining / 60), "minute")} left in class`,
    };
  }
  const until = Math.max(0, Math.ceil((start.getTime() - now.getTime()) / 1000));
  const soon = until < 3600;
  const when = formatLectureTime(start, now, tz);
  if (soon) {
    const label = until < 60 ? `Starts in ${until} s` : `Starts in ${shortDuration(until)}`;
    return {
      kind: "before",
      start,
      end,
      until,
      soon,
      when,
      label,
      spoken:
        until < 60
          ? "Class starts in less than a minute"
          : `Class starts in ${spokenDuration(until)}`,
    };
  }
  return {
    kind: "before",
    start,
    end,
    until,
    soon,
    when,
    label: `Next: ${when} · in ${shortDuration(until)}`,
    spoken: `Next class ${when}, in ${spokenDuration(until)}`,
  };
}

const clockFormatters = new Map<string, Intl.DateTimeFormat>();

/** The current time in New York, in the reader's locale format ("3:12 PM", "15:12"). */
export function formatClock(now: Date, locale?: string, tz = NYU_TIME_ZONE): string {
  const key = `${locale ?? ""}|${tz}`;
  let f = clockFormatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { timeZone: tz, hour: "numeric", minute: "2-digit" });
    clockFormatters.set(key, f);
  }
  return f.format(now);
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

/**
 * The current time in New York as flip-clock parts in the reader's 12/24-hour preference
 * (from the locale): `digits` is always "HH:MM:SS" (two-digit hours so the flaps keep their
 * width) and `period` is "AM"/"PM" on a 12-hour clock, or null on a 24-hour one.
 */
export function clockParts(
  now: Date,
  locale?: string,
  tz = NYU_TIME_ZONE,
): { digits: string; period: string | null } {
  const key = `${locale ?? ""}|${tz}`;
  let f = partsFormatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    partsFormatters.set(key, f);
  }
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    f.formatToParts(now).find((p) => p.type === type)?.value ?? "";
  const twelve = f.resolvedOptions().hour12 ?? false;
  const pad = (s: string) => s.replace(/\D/g, "").padStart(2, "0").slice(-2);
  let h = Number(pad(get("hour")));
  if (!twelve && h === 24) h = 0; // some engines render midnight as 24 with h24
  const digits = `${String(h).padStart(2, "0")}:${pad(get("minute"))}:${pad(get("second"))}`;
  if (!twelve) return { digits, period: null };
  // The locale's own AM/PM word can vary ("a.m.", "午後"); keep the flap short and latin.
  const nyHour = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" })
      .format(now)
      .replace(/\D/g, ""),
  );
  return { digits, period: nyHour % 24 >= 12 ? "PM" : "AM" };
}
