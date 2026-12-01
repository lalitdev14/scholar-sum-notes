import { describe, expect, test } from "bun:test";
import { parseMeetingText } from "./meeting-times";
import {
  clockDigits,
  countdownParts,
  dayLabel,
  durationWords,
  findNextLecture,
  formatLectureTime,
  timeLeft,
  zonedTimeToUtc,
  type ScheduledClass,
} from "./next-lecture";

const cls = (
  name: string,
  meets: string,
  startDate: string | null = "2026-09-02",
  endDate: string | null = "2026-12-14",
): ScheduledClass => ({
  classId: name,
  name,
  meetings: parseMeetingText(meets),
  startDate,
  endDate,
});

describe("zonedTimeToUtc (America/New_York)", () => {
  test("winter (EST, UTC-5)", () => {
    expect(zonedTimeToUtc({ y: 2026, m: 12, d: 1 }, 14 * 60).toISOString()).toBe(
      "2026-12-01T19:00:00.000Z",
    );
  });
  test("summer (EDT, UTC-4)", () => {
    expect(zonedTimeToUtc({ y: 2026, m: 9, d: 15 }, 14 * 60).toISOString()).toBe(
      "2026-09-15T18:00:00.000Z",
    );
  });
  test("day of spring-forward (2027-03-14)", () => {
    expect(zonedTimeToUtc({ y: 2027, m: 3, d: 14 }, 60).toISOString()).toBe(
      "2027-03-14T06:00:00.000Z",
    );
    expect(zonedTimeToUtc({ y: 2027, m: 3, d: 14 }, 10 * 60).toISOString()).toBe(
      "2027-03-14T14:00:00.000Z",
    );
  });
  test("day of fall-back (2026-11-01)", () => {
    expect(zonedTimeToUtc({ y: 2026, m: 11, d: 1 }, 10 * 60).toISOString()).toBe(
      "2026-11-01T15:00:00.000Z",
    );
  });
});

describe("findNextLecture", () => {
  test("soonest upcoming meeting across classes", () => {
    // Thu 2026-11-26 09:00 New York (EST).
    const now = new Date("2026-11-26T14:00:00Z");
    const next = findNextLecture(
      [cls("Algorithms", "TR 2-3:15p"), cls("Databases", "M 2-4:30p")],
      now,
    );
    expect(next?.status).toBe("upcoming");
    expect(next?.item.name).toBe("Algorithms");
    expect(next?.start.toISOString()).toBe("2026-11-26T19:00:00.000Z");
    expect(next?.end.toISOString()).toBe("2026-11-26T20:15:00.000Z");
  });

  test("happening now, then the next one once it ends", () => {
    const items = [cls("Algorithms", "TR 2-3:15p"), cls("Databases", "M 2-4:30p")];
    const during = findNextLecture(items, new Date("2026-11-26T19:30:00Z"));
    expect(during?.status).toBe("now");
    expect(during?.item.name).toBe("Algorithms");
    const after = findNextLecture(items, new Date("2026-11-26T20:15:00Z"));
    expect(after?.status).toBe("upcoming");
    expect(after?.item.name).toBe("Databases");
    expect(after?.start.toISOString()).toBe("2026-11-30T19:00:00.000Z");
  });

  test("across the fall-back change the wall time stays 2:00 pm", () => {
    // Fri 2026-10-30 noon EDT; next Monday (Nov 2) is EST.
    const next = findNextLecture([cls("Databases", "M 2-4:30p")], new Date("2026-10-30T16:00:00Z"));
    expect(next?.start.toISOString()).toBe("2026-11-02T19:00:00.000Z");
    expect(formatLectureTime(next!.start, new Date("2026-10-30T16:00:00Z"))).toBe("Mon 2:00 pm");
  });

  test("across the spring-forward change", () => {
    // Fri 2027-03-12 noon EST; Monday Mar 15 is EDT.
    const next = findNextLecture(
      [cls("Databases", "M 2-4:30p", "2027-01-20", "2027-05-05")],
      new Date("2027-03-12T17:00:00Z"),
    );
    expect(next?.start.toISOString()).toBe("2027-03-15T18:00:00.000Z");
  });

  test("before the term starts: the first meeting on or after the start date", () => {
    const next = findNextLecture(
      [cls("Algorithms", "TR 2-3:15p", "2027-01-20", "2027-05-05")],
      new Date("2026-11-26T14:00:00Z"),
    );
    // 2027-01-20 is a Wednesday, so the first Tue/Thu meeting is Thu Jan 21.
    expect(next?.start.toISOString()).toBe("2027-01-21T19:00:00.000Z");
    expect(formatLectureTime(next!.start, new Date("2026-11-26T14:00:00Z"))).toBe(
      "Thu, Jan 21 · 2:00 pm",
    );
  });

  test("after the end date: nothing upcoming", () => {
    expect(
      findNextLecture([cls("Algorithms", "TR 2-3:15p")], new Date("2026-12-16T14:00:00Z")),
    ).toBeNull();
  });

  test("the last day of term still counts, but not after its last meeting", () => {
    const items = [cls("Algorithms", "TR 2-3:15p", "2026-09-02", "2026-12-10")];
    expect(findNextLecture(items, new Date("2026-12-10T14:00:00Z"))?.start.toISOString()).toBe(
      "2026-12-10T19:00:00.000Z",
    );
    expect(findNextLecture(items, new Date("2026-12-10T21:00:00Z"))).toBeNull();
  });

  test("sections without meetings (TBA) are skipped", () => {
    expect(findNextLecture([cls("Seminar", "TBA")], new Date("2026-11-26T14:00:00Z"))).toBeNull();
  });

  test("no dates means every week", () => {
    const next = findNextLecture(
      [cls("X", "F 9-10a", null, null)],
      new Date("2026-11-26T14:00:00Z"),
    );
    expect(next?.start.toISOString()).toBe("2026-11-27T14:00:00.000Z");
  });
});

describe("formatting", () => {
  test("clock digits and time left", () => {
    expect(clockDigits(3 * 3600 + 12 * 60 + 9)).toBe("03:12:09");
    expect(clockDigits(12 * 60 + 9, true)).toBe("12:09");
    expect(clockDigits(3600, true)).toBe("01:00:00");
    const left = timeLeft(new Date("2026-11-26T19:00:00Z"), new Date("2026-11-26T18:58:59.500Z"));
    expect(left).toEqual({ total: 61, h: 0, m: 1, s: 1 });
    expect(timeLeft(new Date(0), new Date(1000)).total).toBe(0);
  });
  test("words for screen readers", () => {
    expect(durationWords(30)).toBe("less than a minute");
    expect(durationWords(60)).toBe("1 minute");
    expect(durationWords(3 * 3600 + 11 * 60 + 5)).toBe("3 hours 12 minutes");
    expect(durationWords(7200)).toBe("2 hours");
  });
  test("day and time within a week", () => {
    expect(
      formatLectureTime(new Date("2026-11-26T19:00:00Z"), new Date("2026-11-25T12:00:00Z")),
    ).toBe("Thu 2:00 pm");
    expect(
      formatLectureTime(new Date("2026-11-27T14:30:00Z"), new Date("2026-11-25T12:00:00Z")),
    ).toBe("Fri 9:30 am");
  });
});

describe("countdown with days", () => {
  test("under 24 hours: no days, HH:MM:SS", () => {
    expect(countdownParts(23 * 3600 + 59 * 60 + 59)).toEqual({ days: 0, clock: "23:59:59" });
    expect(countdownParts(23 * 60 + 9)).toEqual({ days: 0, clock: "00:23:09" });
    expect(countdownParts(23 * 60 + 9, true)).toEqual({ days: 0, clock: "23:09" });
    expect(countdownParts(0)).toEqual({ days: 0, clock: "00:00:00" });
  });
  test("from 24 hours on: whole days plus the rest", () => {
    expect(countdownParts(86400)).toEqual({ days: 1, clock: "00:00:00" });
    expect(countdownParts(86400 + 3 * 3600 + 12 * 60 + 9)).toEqual({ days: 1, clock: "03:12:09" });
    expect(countdownParts(2 * 86400 + 5)).toEqual({ days: 2, clock: "00:00:05" });
    expect(countdownParts(6 * 86400 + 23 * 3600 + 59 * 60 + 59)).toEqual({
      days: 6,
      clock: "23:59:59",
    });
    // `short` never drops the hours once there are days.
    expect(countdownParts(86400 + 60, true)).toEqual({ days: 1, clock: "00:01:00" });
  });
  test("day label", () => {
    expect(dayLabel(1)).toBe("day");
    expect(dayLabel(2)).toBe("days");
  });
  test("words include days, changing once a minute", () => {
    expect(durationWords(86400)).toBe("1 day");
    expect(durationWords(2 * 86400 + 3 * 3600 + 11 * 60 + 5)).toBe("2 days 3 hours 12 minutes");
    expect(durationWords(86400 + 60)).toBe("1 day 1 minute");
    expect(durationWords(86400 + 3600)).toBe("1 day 1 hour");
    expect(durationWords(86400 + 3600 + 1)).toBe(durationWords(86400 + 3600 + 59));
  });
  test("crossing midnight in New York", () => {
    // Mon 2026-11-30 11:00 pm EST → Wed 2026-12-02 9:30 am EST = 1 day 10 h 30 min.
    const now = new Date("2026-12-01T04:00:00Z");
    const start = zonedTimeToUtc({ y: 2026, m: 12, d: 2 }, 9 * 60 + 30);
    const left = timeLeft(start, now);
    expect(countdownParts(left.total)).toEqual({ days: 1, clock: "10:30:00" });
  });
  test("across the autumn clock change (an extra hour)", () => {
    // Sat 2026-10-31 2:00 pm EDT → Mon 2026-11-02 2:00 pm EST is 49 real hours.
    const now = zonedTimeToUtc({ y: 2026, m: 10, d: 31 }, 14 * 60);
    const start = zonedTimeToUtc({ y: 2026, m: 11, d: 2 }, 14 * 60);
    expect(countdownParts(timeLeft(start, now).total)).toEqual({ days: 2, clock: "01:00:00" });
  });
  test("across the spring clock change (an hour fewer)", () => {
    // Sat 2027-03-13 2:00 pm EST → Mon 2027-03-15 2:00 pm EDT is 47 real hours.
    const now = zonedTimeToUtc({ y: 2027, m: 3, d: 13 }, 14 * 60);
    const start = zonedTimeToUtc({ y: 2027, m: 3, d: 15 }, 14 * 60);
    expect(countdownParts(timeLeft(start, now).total)).toEqual({ days: 1, clock: "23:00:00" });
  });
  test("next lecture several days away shows days on the flaps", () => {
    // Fri 2026-11-27 5:00 pm EST; MW 9:30 class → Mon 2026-11-30 9:30 am = 2 days 16 h 30 min.
    const now = new Date("2026-11-27T22:00:00Z");
    const next = findNextLecture([cls("Algorithms", "MW 9:30-10:45a")], now);
    expect(next?.status).toBe("upcoming");
    expect(countdownParts(timeLeft(next!.start, now).total)).toEqual({
      days: 2,
      clock: "16:30:00",
    });
    expect(formatLectureTime(next!.start, now)).toBe("Mon 9:30 am");
  });
});

describe("next week's lecture (REQ-2026-12-01-next-lecture-misses-next-week-s-class)", () => {
  const DAY_LETTER = ["M", "T", "W", "R", "F", "S", "U"];
  const weekly = (day: number, start = "2026-09-02", end = "2026-12-14") =>
    cls("Weekly", `${DAY_LETTER[day]} 4:55-6:55p`, start, end);

  test("Mon-only class, Mon 30 Nov 11:36 pm New York → next Mon 7 Dec 4:55 pm", () => {
    // 23:36 EST = 04:36 UTC the next day.
    const now = new Date("2026-12-01T04:36:00Z");
    const next = findNextLecture([weekly(0)], now);
    expect(next).not.toBeNull();
    expect(next!.status).toBe("upcoming");
    expect(next!.start.toISOString()).toBe("2026-12-07T21:55:00.000Z");
    expect(next!.end.toISOString()).toBe("2026-12-07T23:55:00.000Z");
    expect(formatLectureTime(next!.start, now)).toBe("Mon, Dec 7 · 4:55 pm");
  });

  test("right after this week's meeting ends, next week's is found", () => {
    // Mon 30 Nov 6:55 pm EST (the instant it ends) and one minute later.
    for (const iso of ["2026-11-30T23:55:00Z", "2026-11-30T23:56:00Z"]) {
      const next = findNextLecture([weekly(0)], new Date(iso));
      expect(next?.start.toISOString()).toBe("2026-12-07T21:55:00.000Z");
    }
  });

  test("sweep: every 15 minutes over a whole week, for each single weekday", () => {
    // Mon 23 Nov 00:00 EST … Mon 30 Nov 00:00 EST (no clock change in between).
    const sweepStart = Date.UTC(2026, 10, 23, 5, 0);
    const step = 15 * 60_000;
    for (let day = 0; day < 7; day++) {
      const item = weekly(day);
      for (let t = sweepStart; t <= sweepStart + 7 * 86400_000; t += step) {
        const now = new Date(t);
        // Expected, computed independently: first meeting (4:55–6:55 pm EST = 21:55–23:55 UTC)
        // on that weekday whose end is after now. 2026-11-23 is a Monday.
        let expected: { start: number; end: number } | null = null;
        for (let k = -1; k <= 2 && !expected; k++) {
          const s = Date.UTC(2026, 10, 23 + day + 7 * k, 21, 55);
          const e = s + 2 * 3600_000;
          if (e > t) expected = { start: s, end: e };
        }
        const next = findNextLecture([item], now);
        const label = `${DAY_LETTER[day]} @ ${now.toISOString()}`;
        expect(next, label).not.toBeNull();
        expect(next!.start.getTime(), label).toBe(expected!.start);
        expect(next!.status, label).toBe(expected!.start <= t ? "now" : "upcoming");
      }
    }
  });

  test("still 'none' when the term has genuinely no meeting left", () => {
    // Term ends Fri 4 Dec; the Monday meeting on 30 Nov was the last one.
    const now = new Date("2026-12-01T04:36:00Z");
    expect(findNextLecture([weekly(0, "2026-09-02", "2026-12-04")], now)).toBeNull();
    // Term ends exactly on next Monday: that meeting still counts.
    expect(findNextLecture([weekly(0, "2026-09-02", "2026-12-07")], now)?.start.toISOString()).toBe(
      "2026-12-07T21:55:00.000Z",
    );
  });

  test("term starting later: the first meeting a week after the start date is found", () => {
    // Term starts Tue 1 Dec; a Monday-only class first meets Mon 7 Dec.
    const now = new Date("2026-11-20T15:00:00Z");
    expect(findNextLecture([weekly(0, "2026-12-01", "2026-12-21")], now)?.start.toISOString()).toBe(
      "2026-12-07T21:55:00.000Z",
    );
  });
});

describe("skipped dates and rooms (Albert import)", () => {
  // Fundamental Algorithms: Mon 4:55–6:55 pm (Warren Weaver 109), Fri 2:45–3:35 pm.
  const alg: ScheduledClass = {
    classId: "alg",
    name: "Fundamental Algorithms",
    meetings: [
      {
        day: 0,
        start: 16 * 60 + 55,
        end: 18 * 60 + 55,
        location: "251 Mercer St (Warren Weaver) Room 109",
      },
      { day: 4, start: 14 * 60 + 45, end: 15 * 60 + 35, location: "19 W 4th St Room 101" },
    ],
    startDate: "2026-09-04",
    endDate: "2026-12-14",
    skipDates: ["2026-10-12", "2026-11-27"],
  };

  test("skips a holiday: Mon Oct 12 is skipped, so the next is Fri Oct 16", () => {
    // Sun Oct 11, noon EDT.
    const next = findNextLecture([alg], new Date("2026-10-11T16:00:00Z"));
    expect(next?.start.toISOString()).toBe("2026-10-16T18:45:00.000Z");
    expect(next?.location).toBe("19 W 4th St Room 101");
  });

  test("returns the meeting's room", () => {
    // Sun Dec 6 → Mon Dec 7 4:55 pm EST.
    const next = findNextLecture([alg], new Date("2026-12-06T16:00:00Z"));
    expect(next?.start.toISOString()).toBe("2026-12-07T21:55:00.000Z");
    expect(next?.location).toBe("251 Mercer St (Warren Weaver) Room 109");
  });

  test("looks past a break longer than a week", () => {
    const weekly: ScheduledClass = {
      classId: "db",
      name: "Database Systems",
      meetings: [{ day: 3, start: 16 * 60 + 55, end: 18 * 60 + 55 }],
      startDate: "2026-09-03",
      endDate: "2026-12-17",
      skipDates: ["2026-11-19", "2026-11-26", "2026-12-03"],
    };
    // Mon Nov 16 → Thu Nov 19, 26 and Dec 3 skipped → Thu Dec 10.
    const next = findNextLecture([weekly], new Date("2026-11-16T16:00:00Z"));
    expect(next?.start.toISOString()).toBe("2026-12-10T21:55:00.000Z");
    // Every remaining date skipped: none left.
    expect(
      findNextLecture(
        [{ ...weekly, skipDates: [...weekly.skipDates!, "2026-12-10", "2026-12-17"] }],
        new Date("2026-11-16T16:00:00Z"),
      ),
    ).toBeNull();
  });

  test("no skipped dates: unchanged behaviour and no location", () => {
    const next = findNextLecture([cls("Calc", "TR 2-3:15p")], new Date("2026-12-01T12:00:00Z"));
    expect(next?.start.toISOString()).toBe("2026-12-01T19:00:00.000Z");
    expect(next?.location).toBeUndefined();
  });
});

describe("week gap (same weekday next week)", () => {
  test("after this week's only meeting has ended, next week's is found", () => {
    // Mon-only class; now Mon Dec 7, 8 pm EST, after the 4:55–6:55 pm lecture.
    const mon: ScheduledClass = {
      classId: "m",
      name: "Mon class",
      meetings: [{ day: 0, start: 16 * 60 + 55, end: 18 * 60 + 55 }],
      startDate: "2026-09-07",
      endDate: "2026-12-21",
    };
    const next = findNextLecture([mon], new Date("2026-12-08T01:00:00Z"));
    expect(next?.start.toISOString()).toBe("2026-12-14T21:55:00.000Z");
  });
});
