/**
 * Which push reminders are due right now (REQ-2026-11-30-class-and-meeting-push-reminders).
 * Pure (the current time is passed in), client-safe and unit-tested.
 *
 * Every class meeting and every timed Google event gets two reminders: 15 and 5 minutes before
 * it starts. The scheduler runs about once a minute, so a reminder is "due" when its time
 * (start − offset) lies in the window [now − 2.5 min, now + 30 s] and the event hasn't started
 * yet. The small lead (30 s) absorbs a tick that fires a few seconds early; the lag (2.5 min)
 * lets a late or skipped tick still send it. Overlapping windows on consecutive ticks are fine:
 * each reminder has a dedupe key (user, kind, ref, start, offset) stored in `reminder_log`
 * before sending, so it goes out once.
 *
 * Class times are New York wall-clock times (America/New_York), converted to real instants per
 * day, so daylight-saving changes are handled; only days within the section's term dates count,
 * and never a skipped date (holidays from an Albert class calendar import).
 */

import type { Meeting } from "@/lib/meeting-times";
import { NYU_TIME_ZONE, zonedParts, zonedTimeToUtc } from "@/lib/next-lecture";

export const REMINDER_OFFSETS = [15, 5] as const;
export type ReminderOffset = (typeof REMINDER_OFFSETS)[number];
/** How late a tick may be and still send a reminder (it never sends after the start). */
export const LATE_TOLERANCE_MS = 150_000;
/** How early a tick may be (a cron firing a few seconds before the minute). */
export const EARLY_TOLERANCE_MS = 30_000;
/** Only events starting within this horizon can have a reminder due (largest offset + margin). */
export const LOOKAHEAD_MS = (15 + 1) * 60_000;

export type ReminderKind = "class" | "meeting";

export type ReminderSettings = { classes: boolean; meetings: boolean };
export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = { classes: true, meetings: true };

/** A student's saved section for one class (from `class_sections` + `classes`). */
export type ReminderClass = {
  userId: string;
  classId: string;
  subject: string;
  code: string;
  meetings: Meeting[];
  /** "YYYY-MM-DD" first day of classes, or null if unknown. */
  startDate: string | null;
  /** "YYYY-MM-DD" last day of classes, or null if unknown. */
  endDate: string | null;
  /** "YYYY-MM-DD" dates with no class (no reminder on them). */
  skipDates?: string[];
};

/** A synced Google event (from `calendar_events`). */
export type ReminderEvent = {
  userId: string;
  eventId: string;
  title: string;
  /** ISO instant. */
  startsAt: string;
  allDay: boolean;
  cancelled?: boolean;
};

export type PushPayload = {
  title: string;
  body: string;
  /** Path to open when the notification is clicked. */
  url: string;
  /** Replaces an earlier notification for the same event (the 5-min one replaces the 15-min). */
  tag: string;
  kind: ReminderKind | "test";
};

export type DueReminder = {
  userId: string;
  kind: ReminderKind;
  refId: string;
  /** ISO instant of the class/meeting start. */
  startsAt: string;
  offsetMin: ReminderOffset;
  payload: PushPayload;
};

type Civil = { y: number; m: number; d: number };

function parseIsoDate(s: string | null | undefined): Civil | null {
  const m = s?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null;
}
const civilKey = (c: Civil) => c.y * 10000 + c.m * 100 + c.d;
const isoOf = (c: Civil) =>
  `${c.y}-${String(c.m).padStart(2, "0")}-${String(c.d).padStart(2, "0")}`;
/** 0 = Monday … 6 = Sunday (same as `Meeting.day`). */
const weekday = (c: Civil) => (new Date(Date.UTC(c.y, c.m - 1, c.d)).getUTCDay() + 6) % 7;

/** True when the `offsetMin` reminder for an event starting at `start` should be sent at `now`. */
export function isReminderDue(start: Date, offsetMin: number, now: Date): boolean {
  const t = now.getTime();
  if (start.getTime() <= t) return false;
  const at = start.getTime() - offsetMin * 60_000;
  return at <= t + EARLY_TOLERANCE_MS && at >= t - LATE_TOLERANCE_MS;
}

/**
 * Start instants of the class's meetings between now and now + LOOKAHEAD_MS (New York time,
 * within term dates, not on skipped dates). Looks at the New York calendar days covering that span (at most two).
 */
export function classStartsSoon(cls: ReminderClass, now: Date, tz = NYU_TIME_ZONE): Date[] {
  if (!cls.meetings.length) return [];
  const first = parseIsoDate(cls.startDate);
  const last = parseIsoDate(cls.endDate);
  const days: Civil[] = [];
  for (const instant of [now, new Date(now.getTime() + LOOKAHEAD_MS)]) {
    const p = zonedParts(instant, tz);
    const c = { y: p.y, m: p.m, d: p.d };
    if (!days.some((d) => civilKey(d) === civilKey(c))) days.push(c);
  }
  const out: Date[] = [];
  const end = now.getTime() + LOOKAHEAD_MS;
  for (const day of days) {
    if (first && civilKey(day) < civilKey(first)) continue;
    if (last && civilKey(day) > civilKey(last)) continue;
    if (cls.skipDates?.includes(isoOf(day))) continue;
    const wd = weekday(day);
    for (const m of cls.meetings) {
      if (m.day !== wd) continue;
      const start = zonedTimeToUtc(day, m.start, tz);
      if (start.getTime() > now.getTime() && start.getTime() <= end) {
        if (!out.some((d) => d.getTime() === start.getTime())) out.push(start);
      }
    }
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "9:30 am" / "1:05 pm" in New York time. */
export function formatClockTime(date: Date, tz = NYU_TIME_ZONE): string {
  const p = zonedParts(date, tz);
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${h12}:${pad(p.minute)} ${p.hour < 12 ? "am" : "pm"}`;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** "Intro to Psychology starts in 15 min · 9:30 am · PSYCH-UA 1" */
export function classReminderText(subject: string, code: string, start: Date, offsetMin: number) {
  const parts = [
    `${clip(subject.trim() || "Your class", 120)} starts in ${offsetMin} min`,
    formatClockTime(start),
  ];
  if (code.trim()) parts.push(code.trim());
  return parts.join(" · ");
}

/** "Study group starts in 15 min · 4:00 pm" */
export function meetingReminderText(title: string, start: Date, offsetMin: number) {
  return `${clip(title.trim() || "Meeting", 120)} starts in ${offsetMin} min · ${formatClockTime(start)}`;
}

/** The dedupe key, matching `reminder_log`'s unique constraint. */
export function reminderKey(
  r: Pick<DueReminder, "userId" | "kind" | "refId" | "startsAt" | "offsetMin">,
) {
  return `${r.userId}|${r.kind}|${r.refId}|${new Date(r.startsAt).toISOString()}|${r.offsetMin}`;
}

/**
 * All reminders due at `now`, for every student in the input (classes only when the student's
 * classes toggle is on, meetings only when the meetings toggle is on; no settings = both on).
 * All-day and cancelled events are skipped. Each reminder appears once (deduplicated by key).
 */
export function computeDueReminders(input: {
  classes: ReminderClass[];
  events: ReminderEvent[];
  settings?: Map<string, ReminderSettings>;
  now: Date;
}): DueReminder[] {
  const { now } = input;
  const prefs = (userId: string) => input.settings?.get(userId) ?? DEFAULT_REMINDER_SETTINGS;
  const out = new Map<string, DueReminder>();
  const add = (r: DueReminder) => {
    const key = reminderKey(r);
    if (!out.has(key)) out.set(key, r);
  };

  for (const cls of input.classes) {
    if (!prefs(cls.userId).classes) continue;
    for (const start of classStartsSoon(cls, now)) {
      for (const offsetMin of REMINDER_OFFSETS) {
        if (!isReminderDue(start, offsetMin, now)) continue;
        const startsAt = start.toISOString();
        add({
          userId: cls.userId,
          kind: "class",
          refId: cls.classId,
          startsAt,
          offsetMin,
          payload: {
            title: classReminderText(cls.subject, cls.code, start, offsetMin),
            body: "Tap to open your notes for this class.",
            url: `/class/${cls.classId}`,
            tag: `class:${cls.classId}:${startsAt}`,
            kind: "class",
          },
        });
      }
    }
  }

  for (const ev of input.events) {
    if (ev.allDay || ev.cancelled) continue;
    if (!prefs(ev.userId).meetings) continue;
    const start = new Date(ev.startsAt);
    if (Number.isNaN(start.getTime())) continue;
    for (const offsetMin of REMINDER_OFFSETS) {
      if (!isReminderDue(start, offsetMin, now)) continue;
      const startsAt = start.toISOString();
      add({
        userId: ev.userId,
        kind: "meeting",
        refId: ev.eventId,
        startsAt,
        offsetMin,
        payload: {
          title: meetingReminderText(ev.title, start, offsetMin),
          body: "From your Google Calendar.",
          url: "/",
          tag: `meeting:${ev.eventId}:${startsAt}`,
          kind: "meeting",
        },
      });
    }
  }

  return [...out.values()].sort(
    (a, b) => a.startsAt.localeCompare(b.startsAt) || a.offsetMin - b.offsetMin,
  );
}

/** The payload of "Send test notification". */
export function testPayload(): PushPayload {
  return {
    title: "LectureLoop reminders are on",
    body: "This is a test. You'll get a reminder 15 and 5 minutes before each class.",
    url: "/",
    tag: "test",
    kind: "test",
  };
}
