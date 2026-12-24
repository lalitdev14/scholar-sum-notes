import { describe, expect, test } from "bun:test";
import { buildAcademicCalendar, classPhase, type CalendarEvent } from "./academic-calendar";
import {
  greetingLines,
  homeGreeting,
  pickLine,
  type GreetingClass,
  type GreetingFacts,
} from "./greetings";
import { lecturesToday, type ScheduledClass } from "./next-lecture";

const algo = { id: "a", subject: "Algorithms" };
const bio = { id: "b", subject: "Biology" };
const on = (c: typeof algo, over: Partial<GreetingClass> = {}): GreetingClass => ({
  ...c,
  phase: "running",
  first: null,
  scheduled: true,
  ...over,
});
const item = (c: typeof algo, start: number, extra = {}): ScheduledClass => ({
  classId: c.id,
  name: c.subject,
  meetings: [{ day: 0, start, end: start + 75 }],
  startDate: "2026-09-02",
  endDate: "2026-12-14",
  ...extra,
});
// Monday, October 5 in New York (UTC-4).
const at = (time: string) => new Date(`2026-10-05T${time}:00-04:00`);
const items = [item(bio, 16 * 60), item(algo, 14 * 60)];
const facts = (time: string, over: Partial<GreetingFacts> = {}): GreetingFacts => ({
  now: at(time),
  hour: Number(time.slice(0, 2)),
  classes: [on(algo), on(bio)],
  today: lecturesToday(items, at(time)),
  dayOff: null,
  nextTerm: null,
  ...over,
});
const today = (time: string, over = {}) =>
  greetingLines(facts(time, over)).today.map((l) => l.text);

test("the greeting follows the clock", () => {
  expect([4, 5, 11, 12, 16, 17, 23, 0].map(homeGreeting)).toEqual([
    "Good evening",
    "Good morning",
    "Good morning",
    "Good afternoon",
    "Good afternoon",
    "Good evening",
    "Good evening",
    "Good evening",
  ]);
});

describe("lecturesToday", () => {
  test("in order, only on the day, within the term and not on skipped dates", () => {
    expect(lecturesToday(items, at("20:00")).map((l) => l.item.name)).toEqual([
      "Algorithms",
      "Biology",
    ]);
    expect(lecturesToday(items, new Date("2026-10-06T12:00:00-04:00"))).toEqual([]);
    expect(lecturesToday(items, new Date("2026-12-21T12:00:00-05:00"))).toEqual([]);
    expect(lecturesToday([item(algo, 840, { skipDates: ["2026-10-05"] })], at("09:00"))).toEqual(
      [],
    );
  });
});

describe("greetingLines", () => {
  test("follows the day's classes", () => {
    expect(today("09:00")).toEqual([
      "Algorithms is at 2:00 pm today.",
      "2 classes ahead today, starting with Algorithms at 2:00 pm.",
    ]);
    expect(today("14:30")[0]).toBe("Algorithms is on now, until 3:15 pm.");
    expect(today("15:30")).toEqual([
      "Biology is at 4:00 pm today.",
      "Ready for Biology at 4:00 pm?",
    ]);
    expect(today("18:00")[1]).toBe("How was Biology today?");
  });
  test("only says there are no classes when every class has times", () => {
    expect(today("09:00", { today: [] })[0]).toStartWith("No classes today.");
    expect(
      today("09:00", { today: [], classes: [on(algo), on(bio, { scheduled: false })] }),
    ).toEqual([]);
  });
  test("everyone gets something, about their courses if they have any", () => {
    for (const time of ["02:00", "09:00", "13:00", "20:00"]) {
      for (const l of greetingLines(facts(time)).course)
        expect(l.text).toMatch(/Algorithms|Biology/);
      expect(greetingLines(facts(time, { classes: [], today: [] })).course.length).toBe(2);
    }
  });
});

describe("the calendar decides which classes are named", () => {
  const all = (over: Partial<GreetingFacts>) => {
    const l = greetingLines(facts("20:00", { today: [], ...over }));
    return [...l.today, ...l.course].map((x) => x.text);
  };
  test("a finished class is never named", () => {
    const lines = all({ classes: [on(algo), on(bio, { phase: "over" })] });
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join()).not.toContain("Biology");
  });
  test("between semesters: the break and the next term", () => {
    const over = { phase: "over" } as const;
    const lines = all({
      classes: [on(algo, over), on(bio, over)],
      nextTerm: { term: "Spring 2027", start: "2027-01-19" },
    });
    expect(lines).toContain("Spring 2027 starts on Tuesday, January 19.");
    expect(lines.join()).not.toMatch(/Algorithms|Biology/);
  });
  test("finals, a class about to start, and a holiday", () => {
    expect(all({ classes: [on(algo, { phase: "finals" })] })[0]).toBe(
      "Finals are on. Time to go over Algorithms?",
    );
    expect(all({ classes: [on(algo, { phase: "upcoming", first: "2027-01-19" })] })[0]).toBe(
      "Algorithms starts on Tuesday, January 19.",
    );
    expect(all({ dayOff: "Fall Break - No classes scheduled" })[0]).toBe(
      "No classes today: Fall Break.",
    );
  });
});

test("classPhase: by the calendar, also without saved times", () => {
  const ev = (term: string, kind: CalendarEvent["kind"], startDate: string): CalendarEvent => ({
    term,
    kind,
    startDate,
    endDate: null,
    followsWeekday: null,
    label: "",
  });
  const cal = buildAcademicCalendar([
    ev("Fall 2026", "term_start", "2026-09-02"),
    ev("Fall 2026", "classes_end", "2026-12-14"),
    ev("Fall 2026", "finals_end", "2026-12-22"),
    ev("Spring 2027", "term_start", "2027-01-19"),
    ev("Spring 2027", "classes_end", "2027-05-04"),
  ]);
  const phase = (today: string, over = {}) =>
    classPhase(cal, { startDate: null, endDate: null, savedAt: "2026-09-10", ...over }, today)
      .phase;
  expect(["2026-12-14", "2026-12-15", "2026-12-22", "2026-12-24"].map((d) => phase(d))).toEqual([
    "running",
    "finals",
    "finals",
    "over",
  ]);
  expect(phase("2026-12-18", { completedOn: "2026-12-17" })).toBe("over");
  expect(phase("2026-12-18", { startDate: "2026-09-02", endDate: "2026-10-20" })).toBe("over");
  expect(phase("2026-12-24", { savedAt: "2026-12-23" })).toBe("upcoming");
  expect(classPhase(null, { startDate: null, endDate: null }, "2026-12-24").phase).toBe("running");
});

test("pickLine: today or a course, and not the last line again", () => {
  const lines = greetingLines(facts("09:00"));
  expect(pickLine(lines, [0, 0], null)?.id).toBe("next-0");
  expect(pickLine(lines, [0, 0], "next-0")?.id).toBe("next-many");
  expect(pickLine(lines, [0.9, 0], null)?.id).toStartWith("course-running-morning");
  const one = { today: [], course: [{ id: "x", text: "x" }] };
  expect(pickLine(one, [0.9, 0.9], "x")?.id).toBe("x");
});
