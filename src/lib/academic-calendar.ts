/**
 * University academic calendar (REQ-2026-12-22-university-academic-calendar): term dates, last
 * day of classes, final exams, holidays and no-class days, and substitution days ("Wednesday:
 * classes meet according to a Monday schedule"). Pure and client-safe, so the countdown, the
 * class timer and the push reminder tick all use the same rules.
 *
 * Dates are civil "YYYY-MM-DD" strings in the university's local time (New York for NYU); they
 * compare correctly as strings.
 *
 * Rules (see `sectionWindow` and `classWeekday`):
 *   - On a holiday / no-class / reading day nobody's class meets.
 *   - On a `classes_follow` day the classes of `follows_weekday` meet instead of that day's own.
 *   - A section belongs to one term: its NYU term (class search id "1274" → "Spring 2027") when
 *     the calendar has that term, otherwise (times the student entered, an Albert import, an
 *     unknown id) the term containing its start date, the date the times were saved, or today,
 *     else the next term to start. Its classes run from the later of its own start date and
 *     the term's first day to the earliest of its own end date, the term's last day of classes
 *     and the day before the student's own "class done" date.
 */

/** 0 = Monday … 6 = Sunday (same as `Meeting.day`). */
export const WEEKDAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export const CALENDAR_EVENT_KINDS = [
  "term_start",
  "classes_end",
  "finals_start",
  "finals_end",
  "term_end",
  "holiday",
  "no_classes",
  "reading_day",
  "classes_follow",
] as const;

export type CalendarEventKind = (typeof CALENDAR_EVENT_KINDS)[number];

export const CALENDAR_KIND_LABELS: Record<CalendarEventKind, string> = {
  term_start: "Term starts (first day of classes)",
  classes_end: "Last day of classes",
  finals_start: "Final exams start",
  finals_end: "Final exams end",
  term_end: "Term ends",
  holiday: "Holiday (no classes)",
  no_classes: "No classes (break)",
  reading_day: "Reading day (no classes)",
  classes_follow: "Substitution day (classes follow another weekday)",
};

/** Kinds on which no class meets, for every day of the event's range. */
export const NO_CLASS_KINDS: readonly CalendarEventKind[] = [
  "holiday",
  "no_classes",
  "reading_day",
];
/** Kinds that may span several days (`end_date`). */
export const RANGE_KINDS: readonly CalendarEventKind[] = NO_CLASS_KINDS;

export function isCalendarKind(v: unknown): v is CalendarEventKind {
  return typeof v === "string" && (CALENDAR_EVENT_KINDS as readonly string[]).includes(v);
}

/** One row of `university_calendar_events`. */
export type CalendarEvent = {
  id?: string;
  term: string;
  kind: CalendarEventKind;
  /** "YYYY-MM-DD". */
  startDate: string;
  /** "YYYY-MM-DD" for a range (a break), else null. */
  endDate: string | null;
  /** For `classes_follow`: 0 = Monday … 6 = Sunday. */
  followsWeekday: number | null;
  label: string;
  sourceUrl?: string | null;
};

/** A term's dates. `end` is the term's last date (finals or term end), for matching sections. */
export type TermWindow = {
  term: string;
  /** First day of classes. */
  start: string;
  /** Last day of classes, when known. */
  classesEnd: string | null;
  /** Last day of the term (latest of classes end, finals, term end), when known. */
  end: string | null;
};

export type AcademicCalendar = {
  /** Terms with a known first day, sorted by it. */
  terms: TermWindow[];
  /** Dates without class → the event's label. */
  noClass: Map<string, string>;
  /** Substitution days → the weekday whose classes meet (0 = Monday). */
  follows: Map<string, { weekday: number; label: string }>;
};

/** At most this many days are expanded per range event (a typo can't make a huge set). */
const MAX_RANGE_DAYS = 120;

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(s: unknown): s is string {
  if (typeof s !== "string") return false;
  const m = s.match(ISO_RE);
  if (!m) return false;
  const t = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return t.getUTCFullYear() === Number(m[1]) && t.getUTCMonth() + 1 === Number(m[2]);
}

/** "YYYY-MM-DD" + n days. */
export function addIsoDays(iso: string, n: number): string {
  const m = iso.match(ISO_RE);
  if (!m) return iso;
  const t = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n));
  return t.toISOString().slice(0, 10);
}

/** 0 = Monday … 6 = Sunday. */
export function isoWeekday(iso: string): number {
  const m = iso.match(ISO_RE);
  if (!m) return -1;
  return (new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay() + 6) % 7;
}

const maxIso = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);
const minIso = (a: string | null, b: string | null) => (!a ? b : !b ? a : a < b ? a : b);

const normTerm = (t: string) => t.trim().replace(/\s+/g, " ").toLowerCase();

/** Builds the date lookups from the calendar events of one university. */
export function buildAcademicCalendar(events: readonly CalendarEvent[]): AcademicCalendar {
  const noClass = new Map<string, string>();
  const follows = new Map<string, { weekday: number; label: string }>();
  const byTerm = new Map<string, { term: string; dates: Partial<Record<string, string>> }>();

  for (const e of events) {
    if (!isIsoDate(e.startDate) || !isCalendarKind(e.kind)) continue;
    const end = e.endDate && isIsoDate(e.endDate) && e.endDate >= e.startDate ? e.endDate : null;
    if (NO_CLASS_KINDS.includes(e.kind)) {
      let day = e.startDate;
      for (let i = 0; i < MAX_RANGE_DAYS && day <= (end ?? e.startDate); i++) {
        if (!noClass.has(day)) noClass.set(day, e.label);
        day = addIsoDays(day, 1);
      }
      continue;
    }
    if (e.kind === "classes_follow") {
      const wd = e.followsWeekday;
      if (typeof wd === "number" && wd >= 0 && wd <= 6) {
        follows.set(e.startDate, { weekday: wd, label: e.label });
      }
      continue;
    }
    const key = normTerm(e.term);
    if (!key) continue;
    const t = byTerm.get(key) ?? { term: e.term.trim(), dates: {} };
    // A range's last day counts for finals ("Final exam period Dec 16–22").
    const last = end ?? e.startDate;
    const prev = t.dates[e.kind];
    if (e.kind === "term_start") t.dates[e.kind] = minIso(prev ?? null, e.startDate) ?? undefined;
    else t.dates[e.kind] = maxIso(prev ?? null, last) ?? undefined;
    byTerm.set(key, t);
  }

  const terms: TermWindow[] = [];
  for (const { term, dates } of byTerm.values()) {
    const start = dates["term_start"];
    if (!start) continue;
    const classesEnd = dates["classes_end"] ?? null;
    const end = [classesEnd, dates["finals_start"], dates["finals_end"], dates["term_end"]].reduce<
      string | null
    >((acc, d) => maxIso(acc, d ?? null), null);
    terms.push({ term, start, classesEnd, end });
  }
  terms.sort((a, b) => a.start.localeCompare(b.start));
  return { terms, noClass, follows };
}

/** An empty calendar (no university calendar known): only the section's own dates apply. */
export const EMPTY_CALENDAR: AcademicCalendar = {
  terms: [],
  noClass: new Map(),
  follows: new Map(),
};

const SEASONS: Record<string, string> = {
  "2": "January",
  "4": "Spring",
  "6": "Summer",
  "8": "Fall",
};

/**
 * The term label of a saved section's term: an NYU class search id ("1274" → "Spring 2027",
 * "1268" → "Fall 2026") or a label itself ("Fall 2026"). Null for manual/Albert placeholders.
 */
export function termLabelOf(term: string | null | undefined): string | null {
  const t = (term ?? "").trim();
  const id = t.match(/^1(\d{2})([2468])$/);
  if (id) return `${SEASONS[id[2]!]} 20${id[1]}`;
  if (/^(january|spring|summer|fall)\s+\d{4}$/i.test(t)) return t.replace(/\s+/g, " ");
  return null;
}

/** The term window whose dates contain `iso` (first day … last day, or … next term's start). */
function termContaining(cal: AcademicCalendar, iso: string): TermWindow | null {
  for (let i = 0; i < cal.terms.length; i++) {
    const t = cal.terms[i]!;
    const next = cal.terms[i + 1];
    const last = t.end ?? (next ? addIsoDays(next.start, -1) : null);
    if (iso >= t.start && (!last || iso <= last)) return t;
  }
  return null;
}

export type SectionDates = {
  /** Saved term: an NYU class search id, a label, or a placeholder ("manual", "albert"). */
  term?: string | null;
  startDate: string | null;
  endDate: string | null;
  /** When the student saved these times (ISO instant or date), to place manual times in a term. */
  savedAt?: string | null;
  /** "YYYY-MM-DD" the student marked the class done (their final): no classes from that day. */
  completedOn?: string | null;
};

/** The calendar term a section belongs to, or null (the calendar doesn't know its term). */
export function sectionTerm(
  cal: AcademicCalendar,
  section: SectionDates,
  today: string,
): TermWindow | null {
  if (!cal.terms.length) return null;
  const label = termLabelOf(section.term);
  if (label) return cal.terms.find((t) => normTerm(t.term) === normTerm(label)) ?? null;
  const start = isIsoDate(section.startDate) ? section.startDate : null;
  const saved = section.savedAt?.slice(0, 10);
  const anchor = start ?? (isIsoDate(saved) ? saved : today);
  const within = termContaining(cal, anchor);
  if (within) return within;
  // Own start date outside every known term (e.g. a January term): keep the section's dates.
  if (start) return null;
  return cal.terms.find((t) => t.start > anchor) ?? null;
}

/**
 * The first and last day a section's classes may meet ("YYYY-MM-DD", null = open), from its own
 * dates, its term's first day and last day of classes, and the student's "class done" date
 * (exclusive: from that day on, no classes).
 */
export function sectionWindow(
  cal: AcademicCalendar | null | undefined,
  section: SectionDates,
  today: string,
): { first: string | null; last: string | null } {
  const own = {
    first: isIsoDate(section.startDate) ? section.startDate : null,
    last: isIsoDate(section.endDate) ? section.endDate : null,
  };
  const term = cal ? sectionTerm(cal, section, today) : null;
  let first = own.first;
  let last = own.last;
  if (term) {
    first = maxIso(first, term.start);
    last = minIso(last, term.classesEnd ?? term.end);
  }
  if (isIsoDate(section.completedOn)) last = minIso(last, addIsoDays(section.completedOn, -1));
  return { first, last };
}

export type ClassPhase = "upcoming" | "running" | "finals" | "over";

/**
 * Where a class is in its semester on `today`, and its first day when it hasn't started. A class
 * without saved times is placed in a term by `savedAt` (when the student added it). Without a
 * known term or dates it counts as running.
 */
export function classPhase(
  cal: AcademicCalendar | null | undefined,
  section: SectionDates,
  today: string,
): { phase: ClassPhase; first: string | null } {
  const { first, last } = sectionWindow(cal, section, today);
  if (isIsoDate(section.completedOn) && section.completedOn <= today)
    return { phase: "over", first };
  if (first && today < first) return { phase: "upcoming", first };
  if (!last || today <= last) return { phase: "running", first };
  const term = cal ? sectionTerm(cal, section, today) : null;
  // A course that ended well before the term's last day of classes has no exam in finals week.
  const toTheEnd = !!term?.classesEnd && last >= addIsoDays(term.classesEnd, -7);
  return { phase: toTheEnd && term.end && today <= term.end ? "finals" : "over", first };
}

/**
 * Which weekday's classes meet on `iso` (0 = Monday): the day's own weekday, the substituted one
 * on a `classes_follow` day, or null on a day without classes (holiday, break, reading day).
 */
export function classWeekday(cal: AcademicCalendar | null | undefined, iso: string): number | null {
  if (cal) {
    if (cal.noClass.has(iso)) return null;
    const f = cal.follows.get(iso);
    if (f) return f.weekday;
  }
  return isoWeekday(iso);
}

/** True when the calendar has days without class or substitution days (look further ahead). */
export function hasDayRules(cal: AcademicCalendar | null | undefined): boolean {
  return !!cal && (cal.noClass.size > 0 || cal.follows.size > 0);
}

/** Today's date ("YYYY-MM-DD") in a time zone. */
export function isoToday(now: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** A database row of `university_calendar_events` → CalendarEvent (bad rows dropped). */
export function eventFromRow(r: {
  id?: string;
  term: string;
  kind: string;
  start_date: string;
  end_date: string | null;
  follows_weekday: number | null;
  label: string;
  source_url?: string | null;
}): CalendarEvent | null {
  if (!isCalendarKind(r.kind) || !isIsoDate(r.start_date)) return null;
  const out: CalendarEvent = {
    term: r.term,
    kind: r.kind,
    startDate: r.start_date,
    endDate: isIsoDate(r.end_date) ? r.end_date : null,
    followsWeekday: r.follows_weekday,
    label: r.label,
    sourceUrl: r.source_url ?? null,
  };
  if (r.id) out.id = r.id;
  return out;
}
