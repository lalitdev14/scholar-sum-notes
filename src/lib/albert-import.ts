/**
 * Turning an NYU Albert "Class Calendar" (.ics) into LectureLoop class schedules
 * (REQ-2026-12-01-import-nyu-albert-class-calendar-file). Pure (no I/O) so it can be
 * unit-tested; the dialog (AlbertImportDialog) does the reading, searching and saving.
 *
 * Saved in `class_sections` like an NYU section, with `section_no = 'Albert'`,
 * `schedule_type = 'ALBERT'`, each meeting's room in `meetings[].location`, and the dates
 * without class (EXDATE) in `skip_dates`.
 */

import { DAY_SHORT, type Meeting } from "@/lib/meeting-times";
import { formatTimeRange, MAX_MEETS_LENGTH } from "@/lib/manual-schedule";
import { groupBySchool } from "@/lib/nyu-schools";
import type { NyuCourse, NyuSection, NyuTerm } from "@/lib/nyu-courses.functions";
import { parseIcs, type IcsEvent } from "@/lib/ics";

export const ALBERT_SECTION_NO = "Albert";
export const ALBERT_SCHEDULE_TYPE = "ALBERT";
/** Largest .ics file accepted (Albert's are a few kB). */
export const MAX_ICS_BYTES = 1024 * 1024;
export const NO_CLASSES_MESSAGE = "We couldn't find classes in this file";
/** At most this many skipped dates are kept per class (a term has a few holidays). */
export const MAX_SKIP_DATES = 60;

/** One weekly meeting from the file, with its room. */
export type AlbertMeeting = Meeting & { location?: string };

/** One course in the file: all VEVENTs with the same title combined. */
export type AlbertCourse = {
  title: string;
  meetings: AlbertMeeting[];
  /** "YYYY-MM-DD" first and last day of classes (earliest DTSTART, latest UNTIL). */
  startDate: string | null;
  endDate: string | null;
  /** Dates with no class (EXDATEs that fall on a meeting day within the term), sorted. */
  skipDates: string[];
};

/** A section to save, with the dates without class. */
export type SectionWithSkips = NyuSection & { skipDates?: string[] };

/** Checks a chosen file before reading it; returns the error to show, or null. */
export function checkIcsFile(file: { name: string; size: number }): string | null {
  if (!/\.ics$/i.test(file.name.trim()))
    return "Choose an .ics file — the Class Calendar download from Albert.";
  if (file.size > MAX_ICS_BYTES)
    return "This file is larger than 1 MB. Choose your Albert .ics file.";
  if (file.size === 0) return NO_CLASSES_MESSAGE;
  return null;
}

/** Title key for matching: case-, space- and punctuation-insensitive. */
export function normTitle(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

type Civil = { y: number; m: number; d: number };
function civil(s: string): Civil {
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  return { y, m, d };
}
const weekdayOf = (s: string) => {
  const c = civil(s);
  return (new Date(Date.UTC(c.y, c.m - 1, c.d)).getUTCDay() + 6) % 7;
};
const addDays = (s: string, n: number) => {
  const c = civil(s);
  return new Date(Date.UTC(c.y, c.m - 1, c.d + n)).toISOString().slice(0, 10);
};

/** The weekly days of an event: BYDAY, or DTSTART's weekday. */
function eventDays(ev: IcsEvent): number[] {
  if (!ev.start) return [];
  return ev.rrule?.byDay.length ? ev.rrule.byDay : [weekdayOf(ev.start.date)];
}

/** Last date of a weekly event: UNTIL, or the COUNT-th occurrence, or the date itself. */
function eventLastDate(ev: IcsEvent, days: number[]): string | null {
  if (!ev.start) return null;
  if (!ev.rrule) return ev.start.date;
  if (ev.rrule.until) return ev.rrule.until;
  if (ev.rrule.count) {
    let n = 0;
    for (let i = 0; i < 7 * 60; i++) {
      const d = addDays(ev.start.date, i);
      if (days.includes(weekdayOf(d)) && ++n >= ev.rrule.count) return d;
    }
  }
  return null;
}

/** A weekly class meeting event (a single or non-weekly event isn't a class pattern). */
function isWeeklyClass(ev: IcsEvent): boolean {
  if (!ev.start || !ev.end || ev.allDay || !ev.summary) return false;
  if (!ev.rrule || ev.rrule.freq !== "WEEKLY" || ev.rrule.interval !== 1) return false;
  return ev.end.date === ev.start.date && ev.end.minutes > ev.start.minutes;
}

/**
 * Groups the file's weekly events by title (first spelling kept, in file order): meetings
 * (day, time, room) combined, term = earliest start to latest end, and skipped dates = the
 * EXDATEs that fall on one of that event's meeting days within its own dates.
 */
export function groupAlbertCourses(events: IcsEvent[]): AlbertCourse[] {
  const byKey = new Map<
    string,
    {
      title: string;
      meetings: AlbertMeeting[];
      starts: string[];
      ends: (string | null)[];
      skips: Set<string>;
    }
  >();
  for (const ev of events) {
    if (!isWeeklyClass(ev)) continue;
    const key = normTitle(ev.summary);
    if (!key) continue;
    const days = eventDays(ev);
    const first = ev.start!.date;
    const last = eventLastDate(ev, days);
    const g = byKey.get(key) ?? {
      title: ev.summary,
      meetings: [],
      starts: [],
      ends: [],
      skips: new Set(),
    };
    for (const day of days) {
      const m: AlbertMeeting = { day, start: ev.start!.minutes, end: ev.end!.minutes };
      if (ev.location) m.location = ev.location.slice(0, 200);
      if (
        !g.meetings.some(
          (x) =>
            x.day === m.day && x.start === m.start && x.end === m.end && x.location === m.location,
        )
      )
        g.meetings.push(m);
    }
    g.starts.push(first);
    g.ends.push(last);
    for (const d of ev.exdates) {
      if (d < first || (last && d > last)) continue;
      if (days.includes(weekdayOf(d))) g.skips.add(d);
    }
    byKey.set(key, g);
  }
  return [...byKey.values()].map((g) => ({
    title: g.title,
    meetings: g.meetings.sort((a, b) => a.day - b.day || a.start - b.start),
    startDate: [...g.starts].sort()[0] ?? null,
    endDate: g.ends.some((e) => !e) ? null : ([...(g.ends as string[])].sort().at(-1) ?? null),
    skipDates: [...g.skips].sort().slice(0, MAX_SKIP_DATES),
  }));
}

/** Reads a file's text into courses, plus the calendar name ("Class Calendar - Fall 2026"). */
export function readAlbertCalendar(text: string): { name: string; courses: AlbertCourse[] } {
  const cal = parseIcs(text);
  return { name: cal.name, courses: groupAlbertCourses(cal.events) };
}

/** "Fall 2026" from a calendar name, or from the first day of classes. */
export function termLabelFor(calendarName: string, startDate: string | null): string | null {
  const m = calendarName.match(/\b(Spring|Summer|Fall|Winter|January)\s+(\d{4})\b/i);
  if (m) return `${m[1]![0]!.toUpperCase()}${m[1]!.slice(1).toLowerCase()} ${m[2]}`;
  if (!startDate) return null;
  const { y, m: mo } = civil(startDate);
  const season = mo === 1 ? "January" : mo <= 5 ? "Spring" : mo <= 8 ? "Summer" : "Fall";
  return `${season} ${y}`;
}

/** The NYU term for the file (by label), else the current one. */
export function pickTerm(
  terms: NyuTerm[] | undefined,
  calendarName: string,
  courses: AlbertCourse[],
): NyuTerm | null {
  if (!terms?.length) return null;
  const starts = courses
    .map((c) => c.startDate)
    .filter((d): d is string => !!d)
    .sort();
  const label = termLabelFor(calendarName, starts[0] ?? null)?.toLowerCase();
  return (
    (label && terms.find((t) => t.label.trim().toLowerCase() === label)) ||
    terms.find((t) => t.current) ||
    terms[0]!
  );
}

/** The student's class with the same title, if any. */
export function matchExistingClass<T extends { subject: string }>(
  title: string,
  classes: T[],
): T | null {
  const key = normTitle(title);
  return classes.find((c) => normTitle(c.subject) === key) ?? null;
}

/** Graduate or undergraduate courses to prefer when matching; null for no preference. */
export type CourseLevel = "graduate" | "undergraduate" | null;

/**
 * The level in Albert's file name, e.g. "…_Class_Calendar_GRAD_Fall_2026.ics" → graduate,
 * "…_UGRD_…" → undergraduate; null when the name says neither.
 */
export function levelFromFileName(name: string | null | undefined): CourseLevel {
  const tokens = (name ?? "")
    .replace(/\.ics$/i, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/);
  if (tokens.includes("UGRD") || tokens.includes("UGRAD")) return "undergraduate";
  if (tokens.includes("GRAD") || tokens.includes("GRD")) return "graduate";
  return null;
}

const GRAD_TOKENS = new Set([
  "MS",
  "MA",
  "MBA",
  "MPA",
  "MFA",
  "MPH",
  "MSW",
  "MENG",
  "MPS",
  "MM",
  "MUP",
  "MSN",
  "PHD",
  "LLM",
  "JD",
  "EDD",
  "DDS",
  "DNP",
  "DPT",
  "MD",
  "GRADUATE",
  "MASTER",
  "MASTERS",
  "DOCTORAL",
  "DOCTORATE",
]);
const UNDERGRAD_TOKENS = new Set([
  "BA",
  "BS",
  "BFA",
  "BM",
  "BSN",
  "MINOR",
  "UNDERGRADUATE",
  "BACHELOR",
  "BACHELORS",
]);

/**
 * The level of the student's saved program (`nyu_program`), e.g. "Computer Science (MS)" or
 * "Full-time MBA" → graduate, "Computer Science (BA)" or "Mathematics (Minor)" →
 * undergraduate; null when unknown ("Other / undeclared").
 */
export function levelFromProgram(program: string | null | undefined): CourseLevel {
  const tokens = (program ?? "")
    .toUpperCase()
    .split(/[^A-Z]+/)
    .filter(Boolean);
  if (tokens.some((t) => GRAD_TOKENS.has(t))) return "graduate";
  if (tokens.some((t) => UNDERGRAD_TOKENS.has(t))) return "undergraduate";
  return null;
}

/** The level to prefer: from the file name, else from the saved program, else none. */
export function preferredLevel(
  fileName: string | null | undefined,
  program: string | null | undefined,
): CourseLevel {
  return levelFromFileName(fileName) ?? levelFromProgram(program);
}

/**
 * The level of an NYU course code: the first letter after the dash is G for graduate
 * ("CSCI-GA 2433", "FINC-GB 2302", "CS-GY 6033") and U for undergraduate ("CSCI-UA 60").
 */
export function codeLevel(code: string): CourseLevel {
  const m = /^\s*[A-Z0-9]+-([A-Z])[A-Z]/i.exec(code);
  const c = m?.[1]?.toUpperCase();
  return c === "G" ? "graduate" : c === "U" ? "undergraduate" : null;
}

/**
 * Search results in preference order: own school at the preferred level, the rest of the own
 * school, other schools at the preferred level, then the rest (original order within each).
 */
function rankTiers(
  results: NyuCourse[],
  schoolId: string | null | undefined,
  level: CourseLevel,
): NyuCourse[][] {
  const { own, other } = groupBySchool(results, schoolId);
  const others = other.map((o) => o.item);
  if (!level) return [own, others];
  const at = (list: NyuCourse[], yes: boolean) =>
    list.filter((c) => (codeLevel(c.code) === level) === yes);
  return [at(own, true), at(own, false), at(others, true), at(others, false)];
}

/**
 * The NYU search result to suggest for a title, taking the first preference tier (see
 * rankTiers) that has results: an exact title match in it, else its top result. Null when none.
 */
export function pickNyuMatch(
  results: NyuCourse[],
  title: string,
  schoolId: string | null | undefined,
  level: CourseLevel = null,
): NyuCourse | null {
  const key = normTitle(title);
  for (const tier of rankTiers(results, schoolId, level)) {
    const hit = tier.find((c) => normTitle(c.title) === key) ?? tier[0];
    if (hit) return hit;
  }
  return null;
}

/** Results in preference order (the order the dialog lists them). */
export function rankResults(
  results: NyuCourse[],
  schoolId: string | null | undefined,
  level: CourseLevel = null,
): NyuCourse[] {
  return rankTiers(results, schoolId, level).flat();
}

/** NYU course code typed by hand, e.g. "CS-GY 6033" (same rule as the sections lookup). */
export function isValidCourseCode(code: string): boolean {
  const c = code.trim();
  return c.length >= 2 && c.length <= 40 && /^[A-Za-z0-9][A-Za-z0-9 .&-]*$/.test(c);
}

/** "Mon 4:55–6:55 pm, Fri 2:45–3:35 pm" (days with the same times share one group: "Mon/Wed …"). */
export function albertMeetsText(meetings: Meeting[]): string {
  const groups = new Map<string, { start: number; end: number; days: number[] }>();
  for (const m of [...meetings].sort((a, b) => a.day - b.day || a.start - b.start)) {
    const k = `${m.start}-${m.end}`;
    const g = groups.get(k) ?? { start: m.start, end: m.end, days: [] };
    if (!g.days.includes(m.day)) g.days.push(m.day);
    groups.set(k, g);
  }
  const text = [...groups.values()]
    .sort((a, b) => a.days[0]! - b.days[0]! || a.start - b.start)
    .map((g) => `${g.days.map((d) => DAY_SHORT[d]).join("/")} ${formatTimeRange(g.start, g.end)}`)
    .join(", ");
  return text.length > MAX_MEETS_LENGTH ? `${text.slice(0, MAX_MEETS_LENGTH - 1)}…` : text;
}

/** True for a saved or listed section imported from Albert. */
export function isAlbertSection(
  s: { scheduleType?: string; type?: string } | null | undefined,
): boolean {
  if (!s) return false;
  return (s.scheduleType ?? s.type ?? "").toUpperCase() === ALBERT_SCHEDULE_TYPE;
}

/** "From Albert · Mon 4:55–6:55 pm, Fri 2:45–3:35 pm" — the label of an imported schedule. */
export function albertLabel(meets: string): string {
  return meets ? `From Albert · ${meets}` : "From Albert";
}

/** The section to save for an imported course. */
export function buildAlbertSection(course: AlbertCourse, term: string): SectionWithSkips {
  return {
    no: ALBERT_SECTION_NO,
    type: ALBERT_SCHEDULE_TYPE,
    meets: albertMeetsText(course.meetings),
    meetings: course.meetings.map((m) => ({ ...m })),
    startDate: course.startDate,
    endDate: course.endDate,
    instructor: "",
    term: term || "albert",
    skipDates: course.skipDates,
  };
}

/**
 * A short room for small spaces: "251 Mercer St (Warren Weaver) Room 109" → "Warren Weaver 109";
 * a location without a building name in brackets is kept as is.
 */
export function shortRoom(location: string | null | undefined): string {
  const loc = (location ?? "").replace(/\s+/g, " ").trim();
  if (!loc) return "";
  const m = loc.match(/\(([^)]+)\)\s*(?:Room|Rm\.?)\s*(.+)$/i);
  if (m) return `${m[1]!.trim()} ${m[2]!.trim()}`;
  return loc;
}

/** "Sep 4" from "2026-09-04". */
export function shortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const { y, m, d } = civil(iso);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** Meetings of a section, one line each: "Mon 4:55–6:55 pm · Warren Weaver 109". */
export function meetingLines(meetings: AlbertMeeting[]): string[] {
  return [...meetings]
    .sort((a, b) => a.day - b.day || a.start - b.start)
    .map((m) => {
      const room = shortRoom(m.location);
      return `${DAY_SHORT[m.day]} ${formatTimeRange(m.start, m.end)}${room ? ` · ${room}` : ""}`;
    });
}
