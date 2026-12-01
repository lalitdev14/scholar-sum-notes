/**
 * A small iCalendar (.ics) reader for NYU Albert's "Class Calendar" export
 * (REQ-2026-12-01-import-nyu-albert-class-calendar-file). Runs in the browser; pure (no I/O)
 * so it can be unit-tested.
 *
 * Reads each VEVENT's SUMMARY, LOCATION, UID, DTSTART/DTEND, RRULE and EXDATEs, with all times
 * converted to New York wall-clock time. Tolerates CRLF or LF line ends, folded lines, and
 * Albert's malformed header (an `X-WR-CALDESC` holding a whole VTIMEZONE on one line, with the
 * first `BEGIN:VEVENT` glued to its end). Nested components (VALARM) are skipped.
 */

import { NYU_TIME_ZONE, zonedParts, zonedTimeToUtc } from "@/lib/next-lecture";

/** A New York wall-clock date and time: `date` "YYYY-MM-DD", `minutes` after midnight. */
export type IcsLocal = { date: string; minutes: number };

export type IcsRrule = {
  freq: string;
  interval: number;
  /** BYDAY as 0 = Monday … 6 = Sunday (empty when not given). */
  byDay: number[];
  /** Last date the rule can produce (New York), from UNTIL; null when not given. */
  until: string | null;
  count: number | null;
};

export type IcsEvent = {
  uid: string;
  summary: string;
  location: string;
  /** Null for all-day (date-only) events. */
  start: IcsLocal | null;
  end: IcsLocal | null;
  /** True when DTSTART is a date without a time. */
  allDay: boolean;
  rrule: IcsRrule | null;
  /** Dates (New York, "YYYY-MM-DD") with no occurrence, sorted and unique. */
  exdates: string[];
};

export type IcsCalendar = { name: string; events: IcsEvent[] };

type Prop = { name: string; params: Record<string, string>; value: string };

const RRULE_DAYS: Record<string, number> = { MO: 0, TU: 1, WE: 2, TH: 3, FR: 4, SA: 5, SU: 6 };
const pad = (n: number) => String(n).padStart(2, "0");

/** Splits the text into unfolded content lines (CRLF, LF or CR line ends). */
export function unfoldLines(text: string): string[] {
  return text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n[ \t]/g, "")
    .split("\n");
}

/** "DTSTART;TZID=America/New_York:20260907T165500" → name, params, value. */
export function parseProp(line: string): Prop | null {
  let inQuotes = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ":" && !inQuotes) {
      colon = i;
      break;
    }
  }
  if (colon <= 0) return null;
  const head = line.slice(0, colon).split(";");
  const name = (head[0] ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9-]+$/.test(name)) return null;
  const params: Record<string, string> = {};
  for (const p of head.slice(1)) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).trim().toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name, params, value: line.slice(colon + 1) };
}

/** Undoes iCalendar text escaping (\\n, \\, \\; \\\\). */
export function unescapeText(v: string): string {
  return v.replace(/\\([\\;,nN])/g, (_m, c: string) => (c === "n" || c === "N" ? "\n" : c));
}

function validTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads an iCalendar DATE or DATE-TIME value as New York wall-clock time. "…Z" is UTC; a TZID
 * other than New York is converted; a floating time (no zone) is taken as New York time.
 */
export function parseIcsDateTime(
  value: string,
  tzid?: string,
): { local: IcsLocal; dateOnly: boolean } | null {
  const m = value.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  if (m[4] === undefined) {
    return { local: { date: `${y}-${pad(mo)}-${pad(d)}`, minutes: 0 }, dateOnly: true };
  }
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const s = Number(m[6] ?? 0);
  if (h > 23 || mi > 59 || s > 60) return null;
  let instant: Date | null = null;
  if (m[7]) instant = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  else if (tzid && tzid !== NYU_TIME_ZONE && validTimeZone(tzid))
    instant = zonedTimeToUtc({ y, m: mo, d }, h * 60 + mi, tzid);
  if (!instant)
    return { local: { date: `${y}-${pad(mo)}-${pad(d)}`, minutes: h * 60 + mi }, dateOnly: false };
  const p = zonedParts(instant, NYU_TIME_ZONE);
  return {
    local: { date: `${p.y}-${pad(p.m)}-${pad(p.d)}`, minutes: p.hour * 60 + p.minute },
    dateOnly: false,
  };
}

/** "FREQ=WEEKLY;UNTIL=20261214T185500;BYDAY=MO" → rule (null when FREQ is missing). */
export function parseRrule(value: string, tzid?: string): IcsRrule | null {
  const parts: Record<string, string> = {};
  for (const kv of value.split(";")) {
    const eq = kv.indexOf("=");
    if (eq > 0) parts[kv.slice(0, eq).trim().toUpperCase()] = kv.slice(eq + 1).trim();
  }
  const freq = (parts["FREQ"] ?? "").toUpperCase();
  if (!freq) return null;
  const byDay = (parts["BYDAY"] ?? "")
    .split(",")
    .map((t) => t.trim().toUpperCase())
    // Weekly rules use plain day codes; "+1MO" style prefixes (monthly) keep just the day.
    .map((t) => RRULE_DAYS[t.replace(/^[+-]?\d+/, "")])
    .filter((d): d is number => d !== undefined);
  const until = parts["UNTIL"]
    ? (parseIcsDateTime(parts["UNTIL"], tzid)?.local.date ?? null)
    : null;
  const count = parts["COUNT"] ? Number(parts["COUNT"]) : NaN;
  const interval = parts["INTERVAL"] ? Number(parts["INTERVAL"]) : 1;
  return {
    freq,
    interval: Number.isInteger(interval) && interval > 0 ? interval : 1,
    byDay: [...new Set(byDay)].sort((a, b) => a - b),
    until,
    count: Number.isInteger(count) && count > 0 ? count : null,
  };
}

/** Parses an .ics file. Never throws: unreadable input gives no events. */
export function parseIcs(text: string): IcsCalendar {
  const calendar: IcsCalendar = { name: "", events: [] };
  if (typeof text !== "string" || !text) return calendar;
  let props: Prop[] | null = null;
  /** Depth of components nested inside the current VEVENT (VALARM …). */
  let nested = 0;

  const finish = (list: Prop[]) => {
    const ev = buildEvent(list);
    if (ev) calendar.events.push(ev);
  };

  for (const raw of unfoldLines(text)) {
    // Albert glues "BEGIN:VEVENT" to the end of its malformed X-WR-CALDESC line: outside an
    // event, split such a line so the event start is seen.
    const pieces = props === null ? raw.split(/(?=BEGIN:VEVENT)/i) : [raw];
    for (const line of pieces) {
      const t = line.trim();
      if (!t) continue;
      const upper = t.toUpperCase();
      if (props === null) {
        if (upper === "BEGIN:VEVENT") {
          props = [];
          nested = 0;
        } else if (upper.startsWith("X-WR-CALNAME")) {
          const p = parseProp(t);
          if (p) calendar.name = unescapeText(p.value).trim();
        }
        continue;
      }
      if (upper.startsWith("BEGIN:")) {
        nested++;
        continue;
      }
      if (upper.startsWith("END:")) {
        if (nested > 0) nested--;
        else if (upper === "END:VEVENT") {
          finish(props);
          props = null;
        }
        continue;
      }
      if (nested > 0) continue;
      const p = parseProp(t);
      if (p) props.push(p);
    }
  }
  return calendar;
}

function buildEvent(list: Prop[]): IcsEvent | null {
  const get = (n: string) => list.find((p) => p.name === n);
  const dtstart = get("DTSTART");
  if (!dtstart) return null;
  const start = parseIcsDateTime(dtstart.value, dtstart.params["TZID"]);
  if (!start) return null;
  const dtend = get("DTEND");
  const end = dtend ? parseIcsDateTime(dtend.value, dtend.params["TZID"]) : null;
  const rruleProp = get("RRULE");
  const exdates = new Set<string>();
  for (const p of list.filter((x) => x.name === "EXDATE")) {
    for (const v of p.value.split(",")) {
      const d = parseIcsDateTime(v, p.params["TZID"]);
      if (d) exdates.add(d.local.date);
    }
  }
  return {
    uid: unescapeText(get("UID")?.value ?? "").trim(),
    summary: unescapeText(get("SUMMARY")?.value ?? "")
      .replace(/\s+/g, " ")
      .trim(),
    location: unescapeText(get("LOCATION")?.value ?? "")
      .replace(/\s+/g, " ")
      .trim(),
    start: start.dateOnly ? null : start.local,
    end: end && !end.dateOnly ? end.local : null,
    allDay: start.dateOnly,
    rrule: rruleProp ? parseRrule(rruleProp.value, dtstart.params["TZID"]) : null,
    exdates: [...exdates].sort(),
  };
}
