import { describe, expect, test } from "bun:test";
import {
  buildClassEvents,
  buildRrule,
  classEventTitle,
  classOccurrences,
  dayHeading,
  googleItems,
  groupMeetings,
  itemTimeLabel,
  mergeComingUp,
  pairSlots,
  parseGoogleEvent,
  type ComingUpItem,
  type SyncedEvent,
} from "./google-calendar";
import type { ScheduledClass } from "./next-lecture";

describe("groupMeetings", () => {
  test("groups days with the same times into one slot, sorted", () => {
    expect(
      groupMeetings([
        { day: 3, start: 840, end: 915 },
        { day: 1, start: 840, end: 915 },
        { day: 0, start: 540, end: 600 },
      ]),
    ).toEqual([
      { slot: "540-600", start: 540, end: 600, days: [0] },
      { slot: "840-915", start: 840, end: 915, days: [1, 3] },
    ]);
  });
  test("drops invalid meetings", () => {
    expect(
      groupMeetings([
        { day: 7, start: 600, end: 660 },
        { day: 1, start: 700, end: 650 },
        { day: 2, start: -5, end: 60 },
      ]),
    ).toEqual([]);
  });
});

describe("buildRrule", () => {
  test("weekly rule with BYDAY (0 = Monday) and no end", () => {
    expect(buildRrule([3, 1], null)).toBe("RRULE:FREQ=WEEKLY;BYDAY=TU,TH");
    expect(buildRrule([0, 2, 4, 5, 6], undefined)).toBe("RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR,SA,SU");
  });
  test("UNTIL is the last second of the last day in New York, in UTC (EDT)", () => {
    // May 5 2027 23:59:59 EDT = May 6 03:59:59 UTC
    expect(buildRrule([1, 3], "2027-05-05")).toBe(
      "RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270506T035959Z",
    );
  });
  test("UNTIL in winter uses EST", () => {
    // Dec 15 2026 23:59:59 EST = Dec 16 04:59:59 UTC
    expect(buildRrule([0], "2026-12-15")).toBe("RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20261216T045959Z");
  });
});

describe("classEventTitle", () => {
  test("Subject (Code)", () => {
    expect(classEventTitle("Calculus I", "MATH-UA 121")).toBe("Calculus I (MATH-UA 121)");
    expect(classEventTitle(" Art ", "")).toBe("Art");
  });
});

describe("buildClassEvents", () => {
  const klass = {
    classId: "c1",
    subject: "Calculus I",
    code: "MATH-UA 121",
    meetings: [
      { day: 1, start: 840, end: 915 },
      { day: 3, start: 840, end: 915 },
    ],
    startDate: "2027-01-20", // a Wednesday
    endDate: "2027-05-05",
  };
  test("one recurring event starting on the first meeting day of term, New York time", () => {
    const events = buildClassEvents(klass, { y: 2026, m: 11, d: 30 });
    expect(events).toHaveLength(1);
    const e = events[0]!;
    expect(e.slot).toBe("840-915");
    expect(e.body.summary).toBe("Calculus I (MATH-UA 121)");
    // First Tue/Thu on or after Wed Jan 20 is Thu Jan 21.
    expect(e.body.start).toEqual({ dateTime: "2027-01-21T14:00:00", timeZone: "America/New_York" });
    expect(e.body.end).toEqual({ dateTime: "2027-01-21T15:15:00", timeZone: "America/New_York" });
    expect(e.body.recurrence).toEqual(["RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270506T035959Z"]);
    expect(e.body.extendedProperties.private).toEqual({
      lectureloop: "class",
      classId: "c1",
      slot: "840-915",
    });
  });
  test("no term dates: starts from today", () => {
    const e = buildClassEvents(
      { ...klass, startDate: null, endDate: null },
      { y: 2026, m: 11, d: 30 },
    );
    // Mon Nov 30 2026 → first Tue is Dec 1.
    expect(e[0]!.body.start.dateTime).toBe("2026-12-01T14:00:00");
    expect(e[0]!.body.recurrence).toEqual(["RRULE:FREQ=WEEKLY;BYDAY=TU,TH"]);
  });
  test("different times on different days → one event per slot", () => {
    const e = buildClassEvents(
      {
        ...klass,
        meetings: [
          { day: 0, start: 540, end: 600 },
          { day: 2, start: 660, end: 720 },
        ],
      },
      { y: 2026, m: 11, d: 30 },
    );
    expect(e.map((x) => x.slot)).toEqual(["540-600", "660-720"]);
  });
  test("no meetings or a term with no meeting day left → no events", () => {
    expect(buildClassEvents({ ...klass, meetings: [] }, { y: 2026, m: 11, d: 30 })).toEqual([]);
    expect(
      buildClassEvents(
        { ...klass, startDate: "2027-01-20", endDate: "2027-01-20" },
        { y: 2026, m: 11, d: 30 },
      ),
    ).toEqual([]);
  });
});

describe("parseGoogleEvent", () => {
  test("timed event", () => {
    expect(
      parseGoogleEvent({
        id: "e1",
        status: "confirmed",
        summary: "Advisor meeting",
        location: "Room 5",
        htmlLink: "https://calendar.google.com/x",
        start: { dateTime: "2026-12-01T10:00:00-05:00" },
        end: { dateTime: "2026-12-01T10:30:00-05:00" },
      }),
    ).toEqual({
      googleEventId: "e1",
      title: "Advisor meeting",
      startsAt: "2026-12-01T15:00:00.000Z",
      endsAt: "2026-12-01T15:30:00.000Z",
      allDay: false,
      location: "Room 5",
      htmlLink: "https://calendar.google.com/x",
    });
  });
  test("all-day event is midnight New York to midnight", () => {
    const e = parseGoogleEvent({
      id: "a",
      start: { date: "2026-12-02" },
      end: { date: "2026-12-03" },
    });
    expect(e).toMatchObject({
      allDay: true,
      title: "(No title)",
      startsAt: "2026-12-02T05:00:00.000Z",
      endsAt: "2026-12-03T05:00:00.000Z",
    });
  });
  test("cancelled, LectureLoop's own, working location and id-less events are skipped", () => {
    const start = { dateTime: "2026-12-01T10:00:00Z" };
    expect(parseGoogleEvent({ id: "x", status: "cancelled", start })).toBeNull();
    expect(
      parseGoogleEvent({
        id: "x",
        start,
        extendedProperties: { private: { lectureloop: "class" } },
      }),
    ).toBeNull();
    expect(parseGoogleEvent({ id: "x", start, eventType: "workingLocation" })).toBeNull();
    expect(parseGoogleEvent({ start })).toBeNull();
    expect(parseGoogleEvent({ id: "x" })).toBeNull();
  });
});

describe("coming up: classes + Google merged", () => {
  // Mon Nov 30 2026, 12:00 New York (17:00 UTC).
  const now = new Date("2026-11-30T17:00:00Z");
  const calc: ScheduledClass = {
    classId: "c1",
    name: "Calculus I",
    code: "MATH-UA 121",
    meetings: [
      { day: 0, start: 600, end: 675 }, // Mon 10:00-11:15 (already over today)
      { day: 1, start: 840, end: 915 }, // Tue 2:00-3:15 pm
    ],
    startDate: "2026-09-02",
    endDate: "2026-12-08",
  };

  test("class occurrences respect the window, past meetings and the end of term", () => {
    const occ = classOccurrences([calc], now);
    // Tue Dec 1, Mon Dec 7, Tue Dec 8 (term ends Dec 8).
    expect(occ.map((o) => o.start.toISOString())).toEqual([
      "2026-12-01T19:00:00.000Z",
      "2026-12-07T15:00:00.000Z",
      "2026-12-08T19:00:00.000Z",
    ]);
    expect(occ[0]).toMatchObject({
      kind: "class",
      classId: "c1",
      title: "Calculus I",
      code: "MATH-UA 121",
    });
  });

  test("a class happening now is still listed", () => {
    const during = new Date("2026-11-30T15:30:00Z"); // 10:30 am NY
    expect(classOccurrences([calc], during)[0]!.start.toISOString()).toBe(
      "2026-11-30T15:00:00.000Z",
    );
  });

  test("Google items: past and beyond 14 days dropped; all-day kept for its day", () => {
    const events: SyncedEvent[] = [
      {
        googleEventId: "past",
        title: "Past",
        startsAt: "2026-11-30T14:00:00Z",
        endsAt: "2026-11-30T15:00:00Z",
        allDay: false,
        location: null,
        htmlLink: null,
      },
      {
        googleEventId: "far",
        title: "Far",
        startsAt: "2026-12-20T14:00:00Z",
        endsAt: null,
        allDay: false,
        location: null,
        htmlLink: null,
      },
      {
        googleEventId: "today",
        title: "Holiday",
        startsAt: "2026-11-30T05:00:00Z",
        endsAt: "2026-12-01T05:00:00Z",
        allDay: true,
        location: null,
        htmlLink: null,
      },
      {
        googleEventId: "m",
        title: "Meeting",
        startsAt: "2026-12-01T19:00:00Z",
        endsAt: "2026-12-01T19:30:00Z",
        allDay: false,
        location: null,
        htmlLink: null,
      },
    ];
    expect(googleItems(events, now).map((g) => g.key)).toEqual(["google:today", "google:m"]);
  });

  test("merge sorts by time; all-day first, classes before Google at the same time", () => {
    const g = googleItems(
      [
        {
          googleEventId: "m",
          title: "Meeting",
          startsAt: "2026-12-01T19:00:00Z",
          endsAt: null,
          allDay: false,
          location: null,
          htmlLink: null,
        },
        {
          googleEventId: "early",
          title: "Coffee",
          startsAt: "2026-12-01T14:00:00Z",
          endsAt: null,
          allDay: false,
          location: null,
          htmlLink: null,
        },
        {
          googleEventId: "ad",
          title: "Holiday",
          startsAt: "2026-12-01T05:00:00Z",
          endsAt: "2026-12-02T05:00:00Z",
          allDay: true,
          location: null,
          htmlLink: null,
        },
      ],
      now,
    );
    const merged = mergeComingUp(classOccurrences([calc], now), g);
    expect(merged.slice(0, 4).map((i) => `${i.kind}:${i.title}`)).toEqual([
      "google:Holiday",
      "google:Coffee",
      "class:Calculus I",
      "google:Meeting",
    ]);
  });

  test("merge drops duplicate keys", () => {
    const a: ComingUpItem = {
      key: "k",
      kind: "google",
      title: "A",
      start: now,
      end: null,
      allDay: false,
    };
    expect(mergeComingUp([], [a, { ...a }])).toHaveLength(1);
  });

  test("labels", () => {
    expect(dayHeading(new Date("2026-11-30T23:00:00Z"), now)).toBe("Today");
    expect(dayHeading(new Date("2026-12-01T19:00:00Z"), now)).toBe("Tomorrow");
    expect(dayHeading(new Date("2026-12-03T19:00:00Z"), now)).toBe("Thu, Dec 3");
    expect(
      itemTimeLabel({
        allDay: false,
        start: new Date("2026-12-01T19:00:00Z"),
        end: new Date("2026-12-01T20:15:00Z"),
      }),
    ).toBe("2:00 – 3:15 pm");
    expect(
      itemTimeLabel({
        allDay: false,
        start: new Date("2026-12-01T16:30:00Z"),
        end: new Date("2026-12-01T17:45:00Z"),
      }),
    ).toBe("11:30 am – 12:45 pm");
    expect(itemTimeLabel({ allDay: true, start: now, end: null })).toBe("All day");
  });
});

describe("pairSlots (changed times update events in place)", () => {
  test("unchanged slots are kept", () => {
    expect(pairSlots(["840-915"], ["840-915"])).toEqual({
      update: [{ from: "840-915", to: "840-915" }],
      create: [],
      remove: [],
    });
  });
  test("a time change reuses the existing event (no create/delete)", () => {
    expect(pairSlots(["840-915"], ["600-675"])).toEqual({
      update: [{ from: "840-915", to: "600-675" }],
      create: [],
      remove: [],
    });
  });
  test("several changed slots pair up in time order", () => {
    expect(pairSlots(["660-720", "540-600"], ["900-960", "480-540"])).toEqual({
      update: [
        { from: "540-600", to: "480-540" },
        { from: "660-720", to: "900-960" },
      ],
      create: [],
      remove: [],
    });
  });
  test("exact matches first, then pairing; only the count difference is created", () => {
    expect(pairSlots(["540-600", "840-915"], ["540-600", "600-660", "900-960"])).toEqual({
      update: [
        { from: "540-600", to: "540-600" },
        { from: "840-915", to: "600-660" },
      ],
      create: ["900-960"],
      remove: [],
    });
  });
  test("fewer slots → only the extra events are deleted; cleared → all deleted; new → created", () => {
    expect(pairSlots(["540-600", "660-720"], ["700-760"])).toEqual({
      update: [{ from: "540-600", to: "700-760" }],
      create: [],
      remove: ["660-720"],
    });
    expect(pairSlots(["540-600"], [])).toEqual({ update: [], create: [], remove: ["540-600"] });
    expect(pairSlots([], ["540-600"])).toEqual({ update: [], create: ["540-600"], remove: [] });
  });
});
