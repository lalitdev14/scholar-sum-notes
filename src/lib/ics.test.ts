import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseIcs, parseIcsDateTime, parseProp, parseRrule, unfoldLines } from "./ics";

const fixture = readFileSync(
  join(import.meta.dir, "__fixtures__/albert-class-calendar.ics"),
  "utf8",
);
const crlf = fixture.replace(/\r?\n/g, "\r\n");
const lf = fixture.replace(/\r\n/g, "\n");

describe("parseIcs on the Albert-shaped fixture", () => {
  test("CRLF and LF give the same result", () => {
    expect(crlf).toContain("\r\n");
    expect(lf).not.toContain("\r");
    expect(parseIcs(lf)).toEqual(parseIcs(crlf));
  });

  test("reads the calendar name and every VEVENT, including the one glued to X-WR-CALDESC", () => {
    const cal = parseIcs(crlf);
    expect(cal.name).toBe("Class Calendar - Fall 2026");
    expect(cal.events.map((e) => e.summary)).toEqual([
      "Foundations of Finance",
      "Fundamental Algorithms",
      "Fundamental Algorithms",
      "Database Systems",
    ]);
  });

  test("ignores the VTIMEZONE text inside the malformed header (no stray events or rules)", () => {
    const cal = parseIcs(crlf);
    expect(cal.events).toHaveLength(4);
    for (const e of cal.events) expect(e.rrule?.freq).toBe("WEEKLY");
  });

  test("reads DTSTART/DTEND (New York), RRULE (BYDAY, UNTIL), EXDATEs and LOCATION", () => {
    const alg = parseIcs(crlf).events[1]!;
    expect(alg.start).toEqual({ date: "2026-09-07", minutes: 16 * 60 + 55 });
    expect(alg.end).toEqual({ date: "2026-09-07", minutes: 18 * 60 + 55 });
    expect(alg.rrule).toEqual({
      freq: "WEEKLY",
      interval: 1,
      byDay: [0],
      until: "2026-12-14",
      count: null,
    });
    expect(alg.exdates).toEqual(["2026-10-12", "2026-11-26", "2026-11-27"]);
    expect(alg.location).toBe("251 Mercer St (Warren Weaver) Room 109");
    expect(alg.uid).toBe("FIXTURE-ALG-0001-1@example.test");
    const fin = parseIcs(crlf).events[0]!;
    expect(fin.exdates).toHaveLength(7);
    expect(fin.rrule?.until).toBe("2026-12-09");
  });
});

describe("parser details", () => {
  test("unfolds folded lines (space or tab continuation)", () => {
    expect(unfoldLines("SUMMARY:Fundamental\r\n  Algorithms\r\nLOCATION:60 Fifth\n\tAve")).toEqual([
      "SUMMARY:Fundamental Algorithms",
      "LOCATION:60 FifthAve",
    ]);
    const text = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "DTSTART;TZID=America/New_York:20260903T165500",
      "DTEND;TZID=America/New_York:20260903T185500",
      "RRULE:FREQ=WEEKLY;UNTIL=2026121",
      " 4T185500;BYDAY=TH",
      "SUMMARY:Database",
      "  Systems",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const [e] = parseIcs(text).events;
    expect(e?.summary).toBe("Database Systems");
    expect(e?.rrule?.until).toBe("2026-12-14");
    expect(e?.rrule?.byDay).toEqual([3]);
  });

  test("UTC times and other zones are converted to New York time", () => {
    expect(parseIcsDateTime("20260907T205500Z")?.local).toEqual({
      date: "2026-09-07",
      minutes: 16 * 60 + 55,
    });
    expect(parseIcsDateTime("20260907T135500", "America/Los_Angeles")?.local).toEqual({
      date: "2026-09-07",
      minutes: 16 * 60 + 55,
    });
    expect(parseIcsDateTime("20261214")).toEqual({
      local: { date: "2026-12-14", minutes: 0 },
      dateOnly: true,
    });
    expect(parseIcsDateTime("garbage")).toBeNull();
    // UNTIL in UTC late at night is still the New York date.
    expect(parseRrule("FREQ=WEEKLY;UNTIL=20261215T035959Z;BYDAY=MO,WE")?.until).toBe("2026-12-14");
  });

  test("comma-separated EXDATEs, escaped text and nested VALARMs", () => {
    const text = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "DTSTART;TZID=America/New_York:20260908T140000",
      "DTEND;TZID=America/New_York:20260908T151500",
      "RRULE:FREQ=WEEKLY;COUNT=10;BYDAY=TU,TH",
      "EXDATE;TZID=America/New_York:20261013T140000,20261103T140000",
      "SUMMARY:Law\\, Ethics \\; Society",
      "BEGIN:VALARM",
      "SUMMARY:Alarm",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\n");
    const [e] = parseIcs(text).events;
    expect(e?.summary).toBe("Law, Ethics ; Society");
    expect(e?.exdates).toEqual(["2026-10-13", "2026-11-03"]);
    expect(e?.rrule?.count).toBe(10);
    expect(e?.rrule?.byDay).toEqual([1, 3]);
  });

  test("parseProp handles params and quoted colons", () => {
    expect(parseProp('ORGANIZER;CN="A: B":MAILTO:x@y.z')).toEqual({
      name: "ORGANIZER",
      params: { CN: "A: B" },
      value: "MAILTO:x@y.z",
    });
    expect(parseProp("no colon here")).toBeNull();
  });

  test("invalid or empty input gives no events", () => {
    expect(parseIcs("").events).toEqual([]);
    expect(parseIcs("hello world\nthis is not a calendar").events).toEqual([]);
    expect(parseIcs("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n").events).toEqual([]);
    expect(parseIcs("BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:No date\nEND:VEVENT").events).toEqual(
      [],
    );
  });
});
