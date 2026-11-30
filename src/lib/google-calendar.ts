/**
 * Google Calendar sync: pure helpers shared by the server and the browser (no I/O), so they can
 * be unit-tested.
 *
 * - Classes → Google: weekly recurring event bodies (RRULE) from `class_sections.meetings`
 *   (day 0 = Monday, minutes after midnight, New York time) and the term dates.
 * - Google → LectureLoop: reading Google event resources into `calendar_events` rows.
 * - The home page "Coming up" list: upcoming class meetings merged with Google events.
 */

import type { Meeting } from "@/lib/meeting-times";
import { NYU_TIME_ZONE, zonedParts, zonedTimeToUtc, type ScheduledClass } from "@/lib/next-lecture";

/** Name of the calendar LectureLoop creates in the student's Google account. */
export const LC_CALENDAR_NAME = "LectureLoop classes";
/** Google events are read this many days ahead. */
export const EVENTS_WINDOW_DAYS = 14;
/** Home page load refreshes Google events when they are older than this. */
export const AUTO_REFRESH_MS = 5 * 60 * 1000;
/** Marker in `extendedProperties.private` of the class events LectureLoop creates. */
export const LC_EVENT_MARKER = "lectureloop";

const RRULE_DAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;

type Civil = { y: number; m: number; d: number };

function parseIsoDate(s: string | null | undefined): Civil | null {
  const m = s?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null;
}
function addDays(c: Civil, n: number): Civil {
  const t = new Date(Date.UTC(c.y, c.m - 1, c.d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
const civilKey = (c: Civil) => c.y * 10000 + c.m * 100 + c.d;
const weekday = (c: Civil) => (new Date(Date.UTC(c.y, c.m - 1, c.d)).getUTCDay() + 6) % 7;
const pad = (n: number) => String(n).padStart(2, "0");
const isoDate = (c: Civil) => `${c.y}-${pad(c.m)}-${pad(c.d)}`;
/** "2027-01-19T14:00:00" (wall-clock time, no offset; Google reads it with `timeZone`). */
function localDateTime(c: Civil, minutes: number) {
  return `${isoDate(c)}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}:00`;
}
/** "20270505T035959Z" */
function rruleUtc(d: Date) {
  return d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

/** Today's date in New York. */
export function nyToday(now: Date): Civil {
  const p = zonedParts(now, NYU_TIME_ZONE);
  return { y: p.y, m: p.m, d: p.d };
}

/** Meetings grouped by identical start/end time: one recurring Google event per group. */
export type MeetingSlot = { slot: string; start: number; end: number; days: number[] };

export function groupMeetings(meetings: Meeting[]): MeetingSlot[] {
  const bySlot = new Map<string, MeetingSlot>();
  for (const m of meetings) {
    if (
      !Number.isInteger(m.day) ||
      m.day < 0 ||
      m.day > 6 ||
      !(m.start >= 0) ||
      !(m.end > m.start) ||
      m.end > 24 * 60
    )
      continue;
    const slot = `${m.start}-${m.end}`;
    const g = bySlot.get(slot) ?? { slot, start: m.start, end: m.end, days: [] };
    if (!g.days.includes(m.day)) g.days.push(m.day);
    bySlot.set(slot, g);
  }
  return [...bySlot.values()]
    .map((g) => ({ ...g, days: [...g.days].sort((a, b) => a - b) }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * The RRULE for weekly meetings on `days` (0 = Monday), ending after the last day of term
 * (`endDate`, New York) when known: "RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270506T035959Z".
 */
export function buildRrule(days: number[], endDate: string | null | undefined): string {
  const byDay = [...new Set(days)]
    .filter((d) => d >= 0 && d <= 6)
    .sort((a, b) => a - b)
    .map((d) => RRULE_DAYS[d])
    .join(",");
  let rule = `RRULE:FREQ=WEEKLY;BYDAY=${byDay}`;
  const last = parseIsoDate(endDate);
  if (last) {
    // UNTIL must be in UTC when DTSTART has a time zone: the last second of the last day in NY.
    const until = new Date(zonedTimeToUtc(addDays(last, 1), 0, NYU_TIME_ZONE).getTime() - 1000);
    rule += `;UNTIL=${rruleUtc(until)}`;
  }
  return rule;
}

/** The first day on or after `from` that falls on one of `days`. */
export function firstMeetingDay(from: Civil, days: number[]): Civil {
  for (let i = 0; i < 7; i++) {
    const d = addDays(from, i);
    if (days.includes(weekday(d))) return d;
  }
  return from;
}

/** What a class event in Google is built from. */
export type ClassForSync = {
  classId: string;
  subject: string;
  code: string;
  meetings: Meeting[];
  startDate: string | null;
  endDate: string | null;
};

/** A Google Calendar event resource (the fields LectureLoop writes). */
export type GoogleEventBody = {
  summary: string;
  description: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  recurrence: string[];
  extendedProperties: { private: Record<string, string> };
  transparency: "opaque";
};

/** "Calculus I (MATH-UA 121)"; just the subject when there's no code. */
export function classEventTitle(subject: string, code: string): string {
  const s = subject.trim();
  const c = code.trim();
  return c && c.toLowerCase() !== s.toLowerCase() ? `${s} (${c})` : s;
}

/**
 * The recurring Google events for a class: one per meeting time slot. Recurrence starts on the
 * first meeting day on/after the start of term (or `today` when unknown) and ends with the term.
 * Empty when there are no usable meetings or the term is over.
 */
export function buildClassEvents(
  klass: ClassForSync,
  today: Civil,
  appUrl = "https://lectureloop.org",
): { slot: string; body: GoogleEventBody }[] {
  const first = parseIsoDate(klass.startDate);
  const last = parseIsoDate(klass.endDate);
  const out: { slot: string; body: GoogleEventBody }[] = [];
  for (const g of groupMeetings(klass.meetings)) {
    const day = firstMeetingDay(first ?? today, g.days);
    if (last && civilKey(day) > civilKey(last)) continue;
    out.push({
      slot: g.slot,
      body: {
        summary: classEventTitle(klass.subject, klass.code),
        description: `Added by LectureLoop. Change these times in LectureLoop (they sync back here): ${appUrl}/class/${klass.classId}`,
        start: { dateTime: localDateTime(day, g.start), timeZone: NYU_TIME_ZONE },
        end: { dateTime: localDateTime(day, g.end), timeZone: NYU_TIME_ZONE },
        recurrence: [buildRrule(g.days, klass.endDate)],
        extendedProperties: {
          private: { [LC_EVENT_MARKER]: "class", classId: klass.classId, slot: g.slot },
        },
        transparency: "opaque",
      },
    });
  }
  return out;
}

/** Start minute of a slot key "840-915" (for ordering). */
const slotStart = (slot: string) => Number(slot.split("-")[0]) || 0;

/**
 * How a class's existing Google events (by slot) map onto its new slots, so changed times
 * update events in place instead of creating new ones: identical slots stay; the remaining old
 * and new slots pair up in time order (each pair is one event updated with the new times);
 * only the difference in count is created or deleted.
 */
export function pairSlots(
  existing: string[],
  wanted: string[],
): { update: { from: string; to: string }[]; create: string[]; remove: string[] } {
  const want = new Set(wanted);
  const have = new Set(existing);
  const update = wanted.filter((w) => have.has(w)).map((w) => ({ from: w, to: w }));
  const oldLeft = existing.filter((e) => !want.has(e)).sort((a, b) => slotStart(a) - slotStart(b));
  const newLeft = wanted.filter((w) => !have.has(w)).sort((a, b) => slotStart(a) - slotStart(b));
  const n = Math.min(oldLeft.length, newLeft.length);
  for (let i = 0; i < n; i++) update.push({ from: oldLeft[i]!, to: newLeft[i]! });
  return { update, create: newLeft.slice(n), remove: oldLeft.slice(n) };
}

/** A Google event resource as read from `events.list` (fields LectureLoop uses). */
export type GoogleEventResource = {
  id?: string;
  status?: string;
  summary?: string;
  location?: string;
  htmlLink?: string;
  eventType?: string;
  start?: { date?: string; dateTime?: string; timeZone?: string };
  end?: { date?: string; dateTime?: string; timeZone?: string };
  extendedProperties?: { private?: Record<string, string> };
};

/** One synced Google event (a `calendar_events` row without user/ids). */
export type SyncedEvent = {
  googleEventId: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  location: string | null;
  htmlLink: string | null;
};

/**
 * Reads a Google event into a row; null for cancelled events, LectureLoop's own class events,
 * working-location entries and anything without an id or start.
 */
export function parseGoogleEvent(e: GoogleEventResource): SyncedEvent | null {
  if (!e.id || e.status === "cancelled") return null;
  if (e.extendedProperties?.private?.[LC_EVENT_MARKER]) return null;
  if (e.eventType === "workingLocation") return null;
  const cut = (s: string | undefined, n: number) => (s ? s.slice(0, n) : null);
  const title = (e.summary ?? "").trim().slice(0, 1000) || "(No title)";
  if (e.start?.dateTime) {
    const start = new Date(e.start.dateTime);
    if (Number.isNaN(start.getTime())) return null;
    const end = e.end?.dateTime ? new Date(e.end.dateTime) : null;
    return {
      googleEventId: e.id,
      title,
      startsAt: start.toISOString(),
      endsAt: end && !Number.isNaN(end.getTime()) ? end.toISOString() : null,
      allDay: false,
      location: cut(e.location, 1000),
      htmlLink: cut(e.htmlLink, 2000),
    };
  }
  const startDay = parseIsoDate(e.start?.date);
  if (!startDay) return null;
  const endDay = parseIsoDate(e.end?.date);
  return {
    googleEventId: e.id,
    title,
    startsAt: zonedTimeToUtc(startDay, 0, NYU_TIME_ZONE).toISOString(),
    endsAt: endDay ? zonedTimeToUtc(endDay, 0, NYU_TIME_ZONE).toISOString() : null,
    allDay: true,
    location: cut(e.location, 1000),
    htmlLink: cut(e.htmlLink, 2000),
  };
}

/** One row of the home page "Coming up" list. */
export type ComingUpItem = {
  key: string;
  kind: "class" | "google";
  title: string;
  start: Date;
  end: Date | null;
  allDay: boolean;
  /** Class items: the class to open. */
  classId?: string;
  code?: string;
  location?: string | null;
  htmlLink?: string | null;
};

/** Every meeting of the student's classes between `now` and `days` days ahead (still running included). */
export function classOccurrences(
  items: ScheduledClass[],
  now: Date,
  days = EVENTS_WINDOW_DAYS,
): ComingUpItem[] {
  const today = nyToday(now);
  const horizon = now.getTime() + days * 86400_000;
  const out: ComingUpItem[] = [];
  for (const item of items) {
    const first = parseIsoDate(item.startDate);
    const last = parseIsoDate(item.endDate);
    for (let i = -1; i <= days; i++) {
      const day = addDays(today, i);
      if (first && civilKey(day) < civilKey(first)) continue;
      if (last && civilKey(day) > civilKey(last)) break;
      const wd = weekday(day);
      for (const m of item.meetings) {
        if (m.day !== wd || !(m.end > m.start)) continue;
        const start = zonedTimeToUtc(day, m.start, NYU_TIME_ZONE);
        const end = zonedTimeToUtc(day, m.end, NYU_TIME_ZONE);
        if (end.getTime() <= now.getTime() || start.getTime() > horizon) continue;
        out.push({
          key: `class:${item.classId}:${start.toISOString()}`,
          kind: "class",
          title: item.name,
          start,
          end,
          allDay: false,
          classId: item.classId,
          ...(item.code ? { code: item.code } : {}),
        });
      }
    }
  }
  return out;
}

/** Google events still to come (or running) in the window, as list rows. */
export function googleItems(
  events: SyncedEvent[],
  now: Date,
  days = EVENTS_WINDOW_DAYS,
): ComingUpItem[] {
  const horizon = now.getTime() + days * 86400_000;
  const out: ComingUpItem[] = [];
  for (const e of events) {
    const start = new Date(e.startsAt);
    const end = e.endsAt ? new Date(e.endsAt) : null;
    if (Number.isNaN(start.getTime())) continue;
    const endsBy = end ?? (e.allDay ? new Date(start.getTime() + 86400_000) : start);
    if (endsBy.getTime() <= now.getTime() || start.getTime() > horizon) continue;
    out.push({
      key: `google:${e.googleEventId}`,
      kind: "google",
      title: e.title,
      start,
      end,
      allDay: e.allDay,
      location: e.location,
      htmlLink: e.htmlLink,
    });
  }
  return out;
}

/**
 * Classes and Google events in time order. Ties: all-day items first on their day, then classes
 * before Google events, then by title. Duplicate keys are dropped.
 */
export function mergeComingUp(classes: ComingUpItem[], google: ComingUpItem[]): ComingUpItem[] {
  const seen = new Set<string>();
  const all = [...classes, ...google].filter((i) => !seen.has(i.key) && seen.add(i.key));
  return all.sort(
    (a, b) =>
      a.start.getTime() - b.start.getTime() ||
      Number(b.allDay) - Number(a.allDay) ||
      (a.kind === b.kind ? 0 : a.kind === "class" ? -1 : 1) ||
      a.title.localeCompare(b.title),
  );
}

/** "Today" / "Tomorrow" / "Wed, Dec 3" for the day heading (New York). */
export function dayHeading(start: Date, now: Date): string {
  const d = nyToday(start);
  const t = nyToday(now);
  if (civilKey(d) === civilKey(t)) return "Today";
  if (civilKey(d) === civilKey(addDays(t, 1))) return "Tomorrow";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: NYU_TIME_ZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(start);
}

/** "2:00 pm" (New York). */
export function clockTime(d: Date): string {
  const p = zonedParts(d, NYU_TIME_ZONE);
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${h12}:${pad(p.minute)} ${p.hour < 12 ? "am" : "pm"}`;
}

/** "All day" or "2:00 – 3:15 pm" / "11:30 am – 12:45 pm" (New York). */
export function itemTimeLabel(item: Pick<ComingUpItem, "allDay" | "start" | "end">): string {
  if (item.allDay) return "All day";
  const start = clockTime(item.start);
  if (!item.end) return start;
  const end = clockTime(item.end);
  const [s, sMer] = start.split(" ");
  const [, eMer] = end.split(" ");
  return sMer === eMer ? `${s} – ${end}` : `${start} – ${end}`;
}
