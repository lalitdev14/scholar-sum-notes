import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ALBERT_SCHEDULE_TYPE,
  ALBERT_SECTION_NO,
  MAX_ICS_BYTES,
  NO_CLASSES_MESSAGE,
  albertLabel,
  albertMeetsText,
  buildAlbertSection,
  checkIcsFile,
  codeLevel,
  isAlbertSection,
  isValidCourseCode,
  levelFromFileName,
  levelFromProgram,
  matchExistingClass,
  meetingLines,
  normTitle,
  pickNyuMatch,
  pickTerm,
  preferredLevel,
  rankResults,
  readAlbertCalendar,
  shortRoom,
  termLabelFor,
} from "./albert-import";
import { parseIcs } from "./ics";
import { groupAlbertCourses } from "./albert-import";

const fixture = readFileSync(
  join(import.meta.dir, "__fixtures__/albert-class-calendar.ics"),
  "utf8",
);
const min = (h: number, m: number) => h * 60 + m;

describe("groupAlbertCourses (fixture shaped like the owner's file)", () => {
  const { name, courses } = readAlbertCalendar(fixture);

  test("three courses, grouped by title in file order", () => {
    expect(name).toBe("Class Calendar - Fall 2026");
    expect(courses.map((c) => c.title)).toEqual([
      "Foundations of Finance",
      "Fundamental Algorithms",
      "Database Systems",
    ]);
  });

  test("Fundamental Algorithms combines lecture and recitation with their rooms", () => {
    const alg = courses[1]!;
    expect(alg.meetings).toEqual([
      {
        day: 0,
        start: min(16, 55),
        end: min(18, 55),
        location: "251 Mercer St (Warren Weaver) Room 109",
      },
      { day: 4, start: min(14, 45), end: min(15, 35), location: "19 W 4th St Room 101" },
    ]);
    expect(alg.startDate).toBe("2026-09-04");
    expect(alg.endDate).toBe("2026-12-14");
  });

  test("skipped dates keep only EXDATEs on a meeting day of that event within its dates", () => {
    const [fin, alg, db] = courses;
    // Finance meets Wednesdays: of its 7 EXDATEs only Nov 25 is a Wednesday.
    expect(fin!.skipDates).toEqual(["2026-11-25"]);
    expect(fin!.startDate).toBe("2026-09-16");
    expect(fin!.endDate).toBe("2026-12-09");
    // Monday lecture: Oct 12; Friday recitation: Nov 27. The recitation's Sep 7 (a Monday) is
    // not a recitation day, so it doesn't cancel the Monday lecture.
    expect(alg!.skipDates).toEqual(["2026-10-12", "2026-11-27"]);
    expect(db!.skipDates).toEqual(["2026-11-26"]);
  });

  test("LF line ends give the same courses", () => {
    expect(readAlbertCalendar(fixture.replace(/\r\n/g, "\n")).courses).toEqual(courses);
  });

  test("non-weekly, all-day and untitled events are left out", () => {
    const text = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "DTSTART;TZID=America/New_York:20260907T100000",
      "DTEND;TZID=America/New_York:20260907T110000",
      "RRULE:FREQ=DAILY;COUNT=3",
      "SUMMARY:Daily thing",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "DTSTART;VALUE=DATE:20260907",
      "RRULE:FREQ=WEEKLY",
      "SUMMARY:All day",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "DTSTART;TZID=America/New_York:20260907T100000",
      "DTEND;TZID=America/New_York:20260907T110000",
      "SUMMARY:Single",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\n");
    expect(groupAlbertCourses(parseIcs(text).events)).toEqual([]);
    expect(readAlbertCalendar("not a calendar").courses).toEqual([]);
  });

  test("weekly event without BYDAY uses DTSTART's weekday; COUNT gives the end date", () => {
    const text = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "DTSTART;TZID=America/New_York:20260908T093000",
      "DTEND;TZID=America/New_York:20260908T104500",
      "RRULE:FREQ=WEEKLY;COUNT=3",
      "SUMMARY:Seminar",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\n");
    const [c] = groupAlbertCourses(parseIcs(text).events);
    expect(c?.meetings).toEqual([{ day: 1, start: min(9, 30), end: min(10, 45) }]);
    expect(c?.endDate).toBe("2026-09-22");
  });
});

describe("file checks", () => {
  test("only .ics up to 1 MB", () => {
    expect(checkIcsFile({ name: "calendar.ics", size: 5000 })).toBeNull();
    expect(checkIcsFile({ name: "CAL.ICS", size: 5000 })).toBeNull();
    expect(checkIcsFile({ name: "calendar.pdf", size: 5000 })).toMatch(/\.ics file/);
    expect(checkIcsFile({ name: "big.ics", size: MAX_ICS_BYTES + 1 })).toMatch(/larger than 1 MB/);
    expect(checkIcsFile({ name: "empty.ics", size: 0 })).toBe(NO_CLASSES_MESSAGE);
  });
});

describe("term and matching", () => {
  const terms = [
    { id: "1274", label: "Spring 2027", current: false },
    { id: "9999", label: "Fall 2026", current: true },
  ];
  test("term from the calendar name, else from the first day of classes", () => {
    expect(termLabelFor("Class Calendar - Fall 2026 ", null)).toBe("Fall 2026");
    expect(termLabelFor("", "2027-01-26")).toBe("January 2027");
    expect(termLabelFor("", "2027-02-01")).toBe("Spring 2027");
    expect(termLabelFor("", "2026-06-01")).toBe("Summer 2026");
    expect(termLabelFor("", null)).toBeNull();
    const { name, courses } = readAlbertCalendar(fixture);
    expect(pickTerm(terms, name, courses)?.id).toBe("9999");
    expect(pickTerm(terms, "Class Calendar - Spring 2027", courses)?.id).toBe("1274");
    expect(pickTerm(terms, "Class Calendar - Fall 2030", [])?.id).toBe("9999");
    expect(pickTerm(undefined, name, courses)).toBeNull();
  });

  test("existing class matched by title, case/space-insensitive", () => {
    const classes = [
      { id: "a", subject: "  fundamental   ALGORITHMS ", code: "CSCI-GA 1170" },
      { id: "b", subject: "Databases", code: "X" },
    ];
    expect(matchExistingClass("Fundamental Algorithms", classes)?.id).toBe("a");
    expect(matchExistingClass("Database Systems", classes)).toBeNull();
    expect(normTitle("Law & Society")).toBe(normTitle("law and  society"));
  });

  test("NYU match: own school first (exact title, else top), then other schools", () => {
    const results = [
      { code: "CS-GY 6033", title: "Design and Analysis of Algorithms I", instructor: "" },
      { code: "CSCI-GA 1170", title: "Fundamental Algorithms", instructor: "" },
      { code: "CSCI-UA 310", title: "Basic Algorithms", instructor: "" },
    ];
    expect(pickNyuMatch(results, "Fundamental Algorithms", "courant")?.code).toBe("CSCI-GA 1170");
    expect(pickNyuMatch(results, "Fundamental Algorithms", "tandon")?.code).toBe("CS-GY 6033");
    expect(pickNyuMatch(results, "Fundamental Algorithms", null)?.code).toBe("CSCI-GA 1170");
    expect(pickNyuMatch([], "X", null)).toBeNull();
    expect(rankResults(results, "tandon").map((c) => c.code)[0]).toBe("CS-GY 6033");
  });

  test("hand-typed course codes", () => {
    expect(isValidCourseCode("CSCI-GA 1170")).toBe(true);
    expect(isValidCourseCode("FINC-GB.2302")).toBe(true);
    expect(isValidCourseCode("x")).toBe(false);
    expect(isValidCourseCode("<script>")).toBe(false);
  });
});

describe("saved section", () => {
  const alg = readAlbertCalendar(fixture).courses[1]!;
  test("meets text and label", () => {
    expect(albertMeetsText(alg.meetings)).toBe("Mon 4:55–6:55 pm, Fri 2:45–3:35 pm");
    expect(albertLabel(albertMeetsText(alg.meetings))).toBe(
      "From Albert · Mon 4:55–6:55 pm, Fri 2:45–3:35 pm",
    );
    expect(
      albertMeetsText([
        { day: 0, start: 570, end: 645 },
        { day: 2, start: 570, end: 645 },
      ]),
    ).toBe("Mon/Wed 9:30–10:45 am");
    expect(albertLabel("")).toBe("From Albert");
  });

  test("buildAlbertSection carries meetings, rooms, term dates and skipped dates", () => {
    const s = buildAlbertSection(alg, "9999");
    expect(s.no).toBe(ALBERT_SECTION_NO);
    expect(s.type).toBe(ALBERT_SCHEDULE_TYPE);
    expect(s.no.length).toBeLessThanOrEqual(20);
    expect(s.type.length).toBeLessThanOrEqual(20);
    expect(s.term).toBe("9999");
    expect(s.meetings).toEqual(alg.meetings);
    expect(s.startDate).toBe("2026-09-04");
    expect(s.endDate).toBe("2026-12-14");
    expect(s.skipDates).toEqual(["2026-10-12", "2026-11-27"]);
    expect(isAlbertSection({ scheduleType: "ALBERT" })).toBe(true);
    expect(isAlbertSection({ type: "LEC" })).toBe(false);
    expect(isAlbertSection(null)).toBe(false);
    expect(buildAlbertSection(alg, "").term).toBe("albert");
  });

  test("short rooms and meeting lines", () => {
    expect(shortRoom("251 Mercer St (Warren Weaver) Room 109")).toBe("Warren Weaver 109");
    expect(shortRoom("44 W 4th St (Kaufman Mgt Ctr) Room 3-50")).toBe("Kaufman Mgt Ctr 3-50");
    expect(shortRoom("60 Fifth Ave Room 110")).toBe("60 Fifth Ave Room 110");
    expect(shortRoom(undefined)).toBe("");
    expect(meetingLines(alg.meetings)).toEqual([
      "Mon 4:55–6:55 pm · Warren Weaver 109",
      "Fri 2:45–3:35 pm · 19 W 4th St Room 101",
    ]);
  });
});

describe("graduate / undergraduate preference (TC-11)", () => {
  const dbResults = [
    { code: "CSCI-UA 60", title: "Database Design and Implementation", instructor: "" },
    { code: "CSCI-GA 2433", title: "Database Systems", instructor: "" },
    { code: "CS-GY 6083", title: "Principles of Database Systems", instructor: "" },
    { code: "INFO-GB 2335", title: "Database Systems", instructor: "" },
  ];

  test("level from Albert's file name", () => {
    expect(levelFromFileName("Jane_Doe_Class_Calendar_GRAD_Fall_2026.ics")).toBe("graduate");
    expect(levelFromFileName("N12345678_Class_Calendar_UGRD_1268.ics")).toBe("undergraduate");
    expect(levelFromFileName("class-calendar-grad.ics")).toBe("graduate");
    expect(levelFromFileName("my calendar.ics")).toBeNull();
    expect(levelFromFileName("Gradebook.ics")).toBeNull();
    expect(levelFromFileName(undefined)).toBeNull();
  });

  test("level from the saved program", () => {
    expect(levelFromProgram("Computer Science (MS)")).toBe("graduate");
    expect(levelFromProgram("Economics (MA/PhD)")).toBe("graduate");
    expect(levelFromProgram("Full-time MBA")).toBe("graduate");
    expect(levelFromProgram("Public Administration (MPA)")).toBe("graduate");
    expect(levelFromProgram("Law (LLM)")).toBe("graduate");
    expect(levelFromProgram("Graduate non-degree")).toBe("graduate");
    expect(levelFromProgram("Computer Science (BA)")).toBe("undergraduate");
    expect(levelFromProgram("Business (BS)")).toBe("undergraduate");
    expect(levelFromProgram("Film and Television (BFA)")).toBe("undergraduate");
    expect(levelFromProgram("Mathematics (Minor)")).toBe("undergraduate");
    expect(levelFromProgram("Undergraduate non-degree")).toBe("undergraduate");
    expect(levelFromProgram("Other / undeclared")).toBeNull();
    expect(levelFromProgram(null)).toBeNull();
  });

  test("file name wins over program; else program; else none", () => {
    expect(preferredLevel("x_Class_Calendar_GRAD_Fall_2026.ics", "Computer Science (BA)")).toBe(
      "graduate",
    );
    expect(preferredLevel("calendar.ics", "Computer Science (BA)")).toBe("undergraduate");
    expect(preferredLevel("calendar.ics", "Other / undeclared")).toBeNull();
  });

  test("level of a course code", () => {
    expect(codeLevel("CSCI-GA 2433")).toBe("graduate");
    expect(codeLevel("FINC-GB 2302")).toBe("graduate");
    expect(codeLevel("CS-GY 6083")).toBe("graduate");
    expect(codeLevel("CSCI-UA 60")).toBe("undergraduate");
    expect(codeLevel("ECON-UA.1")).toBe("undergraduate");
    expect(codeLevel("LAW-LW 10000")).toBeNull();
    expect(codeLevel("nonsense")).toBeNull();
  });

  test("graduate Courant student: Database Systems → CSCI-GA 2433, not CSCI-UA 60", () => {
    expect(pickNyuMatch(dbResults, "Database Systems", "courant", "graduate")?.code).toBe(
      "CSCI-GA 2433",
    );
    // Without a level the own school's exact title still wins here…
    expect(pickNyuMatch(dbResults, "Database Systems", "courant", null)?.code).toBe("CSCI-GA 2433");
    // …but the top own-school result (UA) is taken when the titles differ.
    const fuzzy = dbResults.map((c) => ({ ...c, title: `${c.title} I` }));
    expect(pickNyuMatch(fuzzy, "Database Systems", "courant", null)?.code).toBe("CSCI-UA 60");
    expect(pickNyuMatch(fuzzy, "Database Systems", "courant", "graduate")?.code).toBe(
      "CSCI-GA 2433",
    );
    expect(pickNyuMatch(fuzzy, "Database Systems", "courant", "undergraduate")?.code).toBe(
      "CSCI-UA 60",
    );
  });

  test("ranking: own school + level, own school, other + level, others", () => {
    expect(rankResults(dbResults, "courant", "graduate").map((c) => c.code)).toEqual([
      "CSCI-GA 2433",
      "CSCI-UA 60",
      "CS-GY 6083",
      "INFO-GB 2335",
    ]);
    expect(rankResults(dbResults, "courant", "undergraduate").map((c) => c.code)).toEqual([
      "CSCI-UA 60",
      "CSCI-GA 2433",
      "CS-GY 6083",
      "INFO-GB 2335",
    ]);
    // No school saved: graduate courses of any school first, in search order.
    expect(rankResults(dbResults, null, "graduate").map((c) => c.code)).toEqual([
      "CSCI-GA 2433",
      "CS-GY 6083",
      "INFO-GB 2335",
      "CSCI-UA 60",
    ]);
    expect(pickNyuMatch(dbResults, "Database Systems", null, "undergraduate")?.code).toBe(
      "CSCI-UA 60",
    );
  });
});
