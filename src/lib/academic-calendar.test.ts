import { describe, expect, test } from "bun:test";
import {
  addIsoDays,
  buildAcademicCalendar,
  classWeekday,
  eventFromRow,
  isIsoDate,
  isoToday,
  isoWeekday,
  sectionTerm,
  sectionWindow,
  termLabelOf,
  type CalendarEvent,
} from "@/lib/academic-calendar";
import { findNextLecture, zonedTimeToUtc, type ScheduledClass } from "@/lib/next-lecture";
import { classTimerState } from "@/lib/class-timer";
import { computeDueReminders, type ReminderClass } from "@/lib/reminders";

// The NYU seed (supabase/migrations/20261222120100_seed_nyu_academic_calendar.sql).
const ev = (
  term: string,
  kind: CalendarEvent["kind"],
  startDate: string,
  endDate: string | null = null,
  followsWeekday: number | null = null,
  label = "",
): CalendarEvent => ({ term, kind, startDate, endDate, followsWeekday, label });

const NYU_EVENTS: CalendarEvent[] = [
  ev("Fall 2026", "term_start", "2026-09-02"),
  ev("Fall 2026", "holiday", "2026-09-07", null, null, "Labor Day"),
  ev("Fall 2026", "no_classes", "2026-10-12", null, null, "Fall Break"),
  ev("Fall 2026", "classes_follow", "2026-10-14", null, 0, "Legislative Day"),
  ev("Fall 2026", "holiday", "2026-11-26", "2026-11-27", null, "Thanksgiving Recess"),
  ev("Fall 2026", "classes_end", "2026-12-14"),
  ev("Fall 2026", "finals_start", "2026-12-16"),
  ev("Fall 2026", "finals_end", "2026-12-22"),
  ev("Spring 2027", "term_start", "2027-01-19"),
  ev("Spring 2027", "holiday", "2027-02-15", null, null, "Presidents Day"),
  ev("Spring 2027", "classes_follow", "2027-02-16", null, 0, "Legislative Day"),
  ev("Spring 2027", "no_classes", "2027-03-15", "2027-03-19", null, "Spring Break"),
  ev("Spring 2027", "classes_end", "2027-05-04"),
  ev("Spring 2027", "finals_start", "2027-05-06"),
  ev("Spring 2027", "finals_end", "2027-05-12"),
];
const NYU = buildAcademicCalendar(NYU_EVENTS);

/** A New York wall-clock instant. */
const ny = (y: number, m: number, d: number, h = 0, min = 0) =>
  zonedTimeToUtc({ y, m, d }, h * 60 + min);

// The product owner's class: "Fundamental algorithm", Your times · Mon 4:55–6:55 pm, no dates.
const fundamental = (over: Partial<ScheduledClass> = {}): ScheduledClass => ({
  classId: "c-algo",
  name: "Fundamental algorithm",
  code: "CS-101",
  meetings: [{ day: 0, start: 16 * 60 + 55, end: 18 * 60 + 55 }],
  startDate: null,
  endDate: null,
  term: "manual",
  savedAt: "2026-11-30T15:00:00Z",
  ...over,
});

describe("buildAcademicCalendar", () => {
  test("term windows from the NYU seed", () => {
    expect(NYU.terms).toEqual([
      { term: "Fall 2026", start: "2026-09-02", classesEnd: "2026-12-14", end: "2026-12-22" },
      { term: "Spring 2027", start: "2027-01-19", classesEnd: "2027-05-04", end: "2027-05-12" },
    ]);
  });
  test("ranges are expanded day by day; substitution days kept", () => {
    expect(NYU.noClass.has("2026-11-26")).toBe(true);
    expect(NYU.noClass.has("2026-11-27")).toBe(true);
    expect(NYU.noClass.has("2026-11-28")).toBe(false);
    for (const d of ["2027-03-15", "2027-03-16", "2027-03-17", "2027-03-18", "2027-03-19"])
      expect(NYU.noClass.get(d)).toBe("Spring Break");
    expect(NYU.follows.get("2026-10-14")).toEqual({ weekday: 0, label: "Legislative Day" });
  });
  test("bad rows are ignored", () => {
    const cal = buildAcademicCalendar([
      ev("Fall 2026", "holiday", "2026-13-40"),
      { ...ev("Fall 2026", "classes_follow", "2026-10-14"), followsWeekday: 9 },
      ev("Fall 2026", "holiday", "2026-12-01", "2026-11-01"), // backwards range → single day
    ]);
    expect(cal.noClass.size).toBe(1);
    expect(cal.follows.size).toBe(0);
    expect(cal.terms).toEqual([]);
  });
  test("eventFromRow maps database rows and drops unknown kinds", () => {
    expect(
      eventFromRow({
        id: "x",
        term: "Fall 2026",
        kind: "holiday",
        start_date: "2026-09-07",
        end_date: null,
        follows_weekday: null,
        label: "Labor Day",
      }),
    ).toEqual({
      id: "x",
      term: "Fall 2026",
      kind: "holiday",
      startDate: "2026-09-07",
      endDate: null,
      followsWeekday: null,
      label: "Labor Day",
      sourceUrl: null,
    });
    expect(
      eventFromRow({
        term: "x",
        kind: "nope",
        start_date: "2026-09-07",
        end_date: null,
        follows_weekday: null,
        label: "",
      }),
    ).toBeNull();
  });
});

describe("date helpers", () => {
  test("isIsoDate / addIsoDays / isoWeekday / isoToday", () => {
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(addIsoDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(isoWeekday("2026-12-21")).toBe(0); // Monday
    expect(isoWeekday("2026-10-14")).toBe(2); // Wednesday
    // 2026-12-23 02:00 UTC is still Dec 22 in New York.
    expect(isoToday(new Date("2026-12-23T02:00:00Z"), "America/New_York")).toBe("2026-12-22");
  });
  test("termLabelOf: NYU class search ids and labels", () => {
    expect(termLabelOf("1274")).toBe("Spring 2027");
    expect(termLabelOf("1272")).toBe("January 2027");
    expect(termLabelOf("1268")).toBe("Fall 2026");
    expect(termLabelOf("1266")).toBe("Summer 2026");
    expect(termLabelOf("Fall  2026")).toBe("Fall 2026");
    expect(termLabelOf("manual")).toBeNull();
    expect(termLabelOf("albert")).toBeNull();
    expect(termLabelOf("9999")).toBeNull();
  });
});

describe("sectionTerm / sectionWindow", () => {
  test("NYU term id → that term", () => {
    const s = { term: "1274", startDate: "2027-01-19", endDate: "2027-05-04" };
    expect(sectionTerm(NYU, s, "2026-12-22")?.term).toBe("Spring 2027");
  });
  test("a term the calendar doesn't know (January term) keeps its own dates", () => {
    const s = { term: "1272", startDate: "2027-01-04", endDate: "2027-01-15" };
    expect(sectionTerm(NYU, s, "2026-12-22")).toBeNull();
    expect(sectionWindow(NYU, s, "2026-12-22")).toEqual({
      first: "2027-01-04",
      last: "2027-01-15",
    });
  });
  test("manual times: the term containing the day they were saved", () => {
    expect(sectionTerm(NYU, fundamental(), "2026-12-22")?.term).toBe("Fall 2026");
    // Saved between terms → the next term.
    expect(
      sectionTerm(NYU, fundamental({ savedAt: "2027-01-05T12:00:00Z" }), "2027-01-06")?.term,
    ).toBe("Spring 2027");
    // No save date → today (Dec 22 is still in Fall 2026: finals).
    expect(sectionTerm(NYU, fundamental({ savedAt: null }), "2026-12-22")?.term).toBe("Fall 2026");
  });
  test("effective window: later start, earliest end, day before 'done'", () => {
    expect(
      sectionWindow(NYU, { term: "1268", startDate: "2026-08-30", endDate: null }, "2026-10-01"),
    ).toEqual({ first: "2026-09-02", last: "2026-12-14" });
    expect(
      sectionWindow(
        NYU,
        { term: "1268", startDate: null, endDate: "2026-12-10", completedOn: "2026-12-07" },
        "2026-10-01",
      ),
    ).toEqual({ first: "2026-09-02", last: "2026-12-06" });
    // Without a calendar only the section's own dates and the done date apply.
    expect(
      sectionWindow(null, { startDate: null, endDate: null, completedOn: "2026-12-21" }, "x"),
    ).toEqual({ first: null, last: "2026-12-20" });
  });
  test("classWeekday: holidays, substitution days, ordinary days", () => {
    expect(classWeekday(NYU, "2026-09-07")).toBeNull(); // Labor Day
    expect(classWeekday(NYU, "2026-10-14")).toBe(0); // Wed with a Monday schedule
    expect(classWeekday(NYU, "2026-10-15")).toBe(3); // ordinary Thursday
    expect(classWeekday(null, "2026-09-07")).toBe(0);
  });
});

describe("findNextLecture with the academic calendar", () => {
  test("AC-5 product owner's case: Mon 4:55–6:55 pm manual times, Dec 22 2026 → none", () => {
    // Tue Dec 22 2026, 12:54 pm New York: the card showed "6 days" to Mon Dec 28 4:55 pm.
    const now = ny(2026, 12, 22, 12, 54);
    // Without the calendar (the old behaviour) it still counts down to Dec 28.
    expect(findNextLecture([fundamental()], now)?.start.getTime()).toBe(
      ny(2026, 12, 28, 16, 55).getTime(),
    );
    expect(findNextLecture([fundamental()], now, undefined, NYU)).toBeNull();
    // Same without a save date (matched by today) and through the break.
    expect(findNextLecture([fundamental({ savedAt: null })], now, undefined, NYU)).toBeNull();
    expect(findNextLecture([fundamental()], ny(2027, 1, 10, 12, 0), undefined, NYU)).toBeNull();
    // The class timer reads "ended".
    expect(classTimerState(fundamental(), now, undefined, NYU).kind).toBe("ended");
  });

  test("AC-5: last meeting is on the last day of classes (Mon Dec 14)", () => {
    const next = findNextLecture([fundamental()], ny(2026, 12, 11, 9, 0), undefined, NYU);
    expect(next?.start.getTime()).toBe(ny(2026, 12, 14, 16, 55).getTime());
    expect(findNextLecture([fundamental()], ny(2026, 12, 14, 19, 0), undefined, NYU)).toBeNull();
  });

  test("AC-5: an NYU Fall section (term 1268) has nothing after classes end", () => {
    const s = fundamental({ term: "1268", savedAt: null, startDate: "2026-09-02", endDate: null });
    expect(findNextLecture([s], ny(2026, 12, 22, 12, 0), undefined, NYU)).toBeNull();
  });

  test("next term's section counts down to its first week", () => {
    const s = fundamental({ term: "1274", startDate: null, savedAt: "2026-12-20T00:00:00Z" });
    // Spring classes begin Tue Jan 19 → first Monday meeting Jan 25.
    const next = findNextLecture([s], ny(2026, 12, 22, 12, 0), undefined, NYU);
    expect(next?.start.getTime()).toBe(ny(2027, 1, 25, 16, 55).getTime());
    // Manual times saved during the break belong to Spring too.
    const manual = fundamental({ savedAt: "2027-01-05T12:00:00Z" });
    expect(findNextLecture([manual], ny(2027, 1, 6, 9, 0), undefined, NYU)?.start.getTime()).toBe(
      ny(2027, 1, 25, 16, 55).getTime(),
    );
  });

  test("AC-3: a holiday is skipped (Labor Day, Mon Sep 7 2026)", () => {
    const next = findNextLecture([fundamental()], ny(2026, 9, 6, 12, 0), undefined, NYU);
    expect(next?.start.getTime()).toBe(ny(2026, 9, 14, 16, 55).getTime());
  });

  test("AC-3: a multi-day break is skipped (Spring Break Mar 15–19 2027)", () => {
    const mw = fundamental({
      term: "1274",
      savedAt: null,
      meetings: [
        { day: 0, start: 600, end: 675 },
        { day: 2, start: 600, end: 675 },
      ],
    });
    const next = findNextLecture([mw], ny(2027, 3, 12, 12, 0), undefined, NYU);
    expect(next?.start.getTime()).toBe(ny(2027, 3, 22, 10, 0).getTime());
  });

  test("AC-3: Thanksgiving (Thu–Fri) is skipped", () => {
    const tr = fundamental({
      meetings: [
        { day: 1, start: 840, end: 915 },
        { day: 3, start: 840, end: 915 },
      ],
    });
    const next = findNextLecture([tr], ny(2026, 11, 24, 16, 0), undefined, NYU);
    expect(next?.start.getTime()).toBe(ny(2026, 12, 1, 14, 0).getTime());
  });

  test("AC-4: on a substitution day Monday classes meet, Wednesday classes don't", () => {
    // Sun Oct 11: Mon Oct 12 is Fall Break → the Monday class meets Wed Oct 14.
    const mon = findNextLecture([fundamental()], ny(2026, 10, 11, 12, 0), undefined, NYU);
    expect(mon?.start.getTime()).toBe(ny(2026, 10, 14, 16, 55).getTime());
    // A Wednesday-only class skips Oct 14 → Oct 21.
    const wed = fundamental({ meetings: [{ day: 2, start: 600, end: 675 }] });
    expect(findNextLecture([wed], ny(2026, 10, 13, 12, 0), undefined, NYU)?.start.getTime()).toBe(
      ny(2026, 10, 21, 10, 0).getTime(),
    );
    // Spring: Presidents Day Mon Feb 15, Monday schedule on Tue Feb 16.
    const spring = fundamental({ term: "1274", savedAt: null });
    expect(findNextLecture([spring], ny(2027, 2, 14, 12, 0), undefined, NYU)?.start.getTime()).toBe(
      ny(2027, 2, 16, 16, 55).getTime(),
    );
  });

  test("AC-6: marked done → no lecture from that date; undo brings it back", () => {
    const now = ny(2026, 12, 4, 12, 0);
    expect(
      findNextLecture([fundamental({ completedOn: "2026-12-07" })], now, undefined, NYU),
    ).toBeNull();
    expect(
      classTimerState(fundamental({ completedOn: "2026-12-07" }), now, undefined, NYU).kind,
    ).toBe("ended");
    // Done later: lectures before that date still count.
    expect(
      findNextLecture([fundamental({ completedOn: "2026-12-14" })], now, undefined, NYU)?.start,
    ).toEqual(ny(2026, 12, 7, 16, 55));
    // Undo (no date).
    expect(findNextLecture([fundamental()], now, undefined, NYU)?.start).toEqual(
      ny(2026, 12, 7, 16, 55),
    );
  });

  test("AC-6: one class done, the other still counts down", () => {
    const other = fundamental({
      classId: "c-db",
      name: "Databases",
      meetings: [{ day: 1, start: 600, end: 675 }],
    });
    const next = findNextLecture(
      [fundamental({ completedOn: "2026-12-04" }), other],
      ny(2026, 12, 4, 12, 0),
      undefined,
      NYU,
    );
    expect(next?.item.name).toBe("Databases");
  });

  test("AC-10: Albert skip dates and section dates still apply on top of the calendar", () => {
    const albert = fundamental({
      term: "albert",
      startDate: "2026-09-02",
      endDate: "2026-12-07",
      skipDates: ["2026-11-30"],
    });
    expect(
      findNextLecture([albert], ny(2026, 11, 29, 12, 0), undefined, NYU)?.start.getTime(),
    ).toBe(ny(2026, 12, 7, 16, 55).getTime());
    expect(findNextLecture([albert], ny(2026, 12, 8, 12, 0), undefined, NYU)).toBeNull();
  });

  test("an empty calendar changes nothing", () => {
    const cal = buildAcademicCalendar([]);
    expect(
      findNextLecture([fundamental()], ny(2026, 12, 22, 12, 54), undefined, cal)?.start,
    ).toEqual(ny(2026, 12, 28, 16, 55));
  });
});

describe("AC-8: reminders follow the calendar", () => {
  const rc = (over: Partial<ReminderClass> = {}): ReminderClass => ({
    userId: "u1",
    classId: "c-algo",
    subject: "Fundamental algorithm",
    code: "CS-101",
    meetings: [{ day: 0, start: 16 * 60 + 55, end: 18 * 60 + 55 }],
    startDate: null,
    endDate: null,
    term: "manual",
    savedAt: "2026-11-30T15:00:00Z",
    ...over,
  });
  // 15 minutes before 4:55 pm.
  const at = (y: number, m: number, d: number) => ny(y, m, d, 16, 40);
  const due = (cls: ReminderClass, now: Date, calendar = NYU) =>
    computeDueReminders({ classes: [cls], now, calendarFor: () => calendar });

  test("an ordinary Monday sends the 15-minute reminder", () => {
    expect(due(rc(), at(2026, 12, 7))).toHaveLength(1);
  });
  test("no reminder on a holiday (Labor Day); without the calendar there was one", () => {
    expect(due(rc(), at(2026, 9, 7))).toHaveLength(0);
    expect(computeDueReminders({ classes: [rc()], now: at(2026, 9, 7) })).toHaveLength(1);
  });
  test("no reminder after classes end (product owner's Mondays Dec 21, Dec 28)", () => {
    expect(due(rc(), at(2026, 12, 21))).toHaveLength(0);
    expect(due(rc(), at(2026, 12, 28))).toHaveLength(0);
  });
  test("no reminder after the class is marked done", () => {
    expect(due(rc({ completedOn: "2026-12-07" }), at(2026, 12, 7))).toHaveLength(0);
    expect(due(rc({ completedOn: "2026-12-08" }), at(2026, 12, 7))).toHaveLength(1);
  });
  test("substitution day: Monday class reminded on Wed Oct 14", () => {
    const r = due(rc(), ny(2026, 10, 14, 16, 40));
    expect(r).toHaveLength(1);
    expect(r[0]!.startsAt).toBe(ny(2026, 10, 14, 16, 55).toISOString());
  });
});
