import { describe, expect, test } from "bun:test";
import {
  classReminderText,
  classStartsSoon,
  computeDueReminders,
  formatClockTime,
  isReminderDue,
  reminderKey,
  testPayload,
  type ReminderClass,
} from "@/lib/reminders";

// Mon/Wed 9:30–10:45 am New York, autumn term.
const psych: ReminderClass = {
  userId: "u1",
  classId: "c-psych",
  subject: "Intro to Psychology",
  code: "PSYCH-UA 1",
  meetings: [
    { day: 0, start: 570, end: 645 },
    { day: 2, start: 570, end: 645 },
  ],
  startDate: "2026-09-02",
  endDate: "2026-12-15",
};

const at = (iso: string) => new Date(iso);
const due = (classes: ReminderClass[], now: string) =>
  computeDueReminders({ classes, now: at(now) });

describe("isReminderDue", () => {
  const start = at("2026-11-30T14:30:00Z");
  test("exactly at T-15 and T-5", () => {
    expect(isReminderDue(start, 15, at("2026-11-30T14:15:00Z"))).toBe(true);
    expect(isReminderDue(start, 5, at("2026-11-30T14:25:00Z"))).toBe(true);
  });
  test("not a minute early", () => {
    expect(isReminderDue(start, 15, at("2026-11-30T14:14:00Z"))).toBe(false);
    expect(isReminderDue(start, 5, at("2026-11-30T14:24:00Z"))).toBe(false);
  });
  test("a few seconds early is fine", () => {
    expect(isReminderDue(start, 15, at("2026-11-30T14:14:50Z"))).toBe(true);
  });
  test("up to ~2 minutes late still sends", () => {
    expect(isReminderDue(start, 15, at("2026-11-30T14:17:00Z"))).toBe(true);
    expect(isReminderDue(start, 5, at("2026-11-30T14:27:00Z"))).toBe(true);
    expect(isReminderDue(start, 15, at("2026-11-30T14:18:00Z"))).toBe(false);
  });
  test("never at or after the start", () => {
    expect(isReminderDue(start, 5, at("2026-11-30T14:30:00Z"))).toBe(false);
    expect(isReminderDue(at("2026-11-30T14:26:00Z"), 5, at("2026-11-30T14:26:30Z"))).toBe(false);
  });
});

describe("class reminders", () => {
  test("T-15 and T-5 on a Monday in winter (EST)", () => {
    expect(due([psych], "2026-11-30T14:14:00Z")).toHaveLength(0);
    const r15 = due([psych], "2026-11-30T14:15:00Z");
    expect(r15).toHaveLength(1);
    expect(r15[0]).toMatchObject({
      userId: "u1",
      kind: "class",
      refId: "c-psych",
      startsAt: "2026-11-30T14:30:00.000Z",
      offsetMin: 15,
    });
    expect(r15[0]!.payload.title).toBe(
      "Intro to Psychology starts in 15 min · 9:30 am · PSYCH-UA 1",
    );
    expect(r15[0]!.payload.url).toBe("/class/c-psych");
    for (let m = 16; m <= 24; m++) {
      expect(due([psych], `2026-11-30T14:${m}:00Z`).filter((r) => r.offsetMin === 5)).toHaveLength(
        0,
      );
    }
    const r5 = due([psych], "2026-11-30T14:25:00Z");
    expect(r5).toHaveLength(1);
    expect(r5[0]!.offsetMin).toBe(5);
    expect(r5[0]!.payload.title).toBe("Intro to Psychology starts in 5 min · 9:30 am · PSYCH-UA 1");
    expect(due([psych], "2026-11-30T14:31:00Z")).toHaveLength(0);
  });

  test("DST: before fall-back (EDT) the class is at 13:30Z", () => {
    expect(due([psych], "2026-10-26T13:15:00Z")).toHaveLength(1);
    expect(due([psych], "2026-10-26T14:15:00Z")).toHaveLength(0);
  });

  test("DST: Monday after fall-back the class is at 14:30Z", () => {
    expect(due([psych], "2026-11-02T13:15:00Z")).toHaveLength(0);
    expect(due([psych], "2026-11-02T14:15:00Z")).toHaveLength(1);
  });

  test("DST: Monday after spring-forward the class is at 13:30Z", () => {
    const spring = { ...psych, startDate: "2026-09-01", endDate: "2027-05-15" };
    const r = due([spring], "2027-03-15T13:15:00Z");
    expect(r).toHaveLength(1);
    expect(r[0]!.startsAt).toBe("2027-03-15T13:30:00.000Z");
    expect(r[0]!.payload.title).toContain("9:30 am");
    expect(due([spring], "2027-03-15T14:15:00Z")).toHaveLength(0);
  });

  test("term dates and meeting days", () => {
    expect(due([psych], "2026-12-01T14:15:00Z")).toHaveLength(0); // Tuesday
    expect(due([psych], "2026-12-16T14:15:00Z")).toHaveLength(0); // Wed after term
    expect(due([psych], "2026-08-31T13:15:00Z")).toHaveLength(0); // Mon before term
    expect(due([psych], "2026-12-14T14:15:00Z")).toHaveLength(1); // last Monday
    expect(due([psych], "2026-12-02T14:15:00Z")).toHaveLength(1); // Wednesday
    expect(due([{ ...psych, meetings: [] }], "2026-11-30T14:15:00Z")).toHaveLength(0);
  });

  test("unknown term dates: every matching weekday counts", () => {
    const open = { ...psych, startDate: null, endDate: null };
    expect(due([open], "2027-06-07T13:15:00Z")).toHaveLength(1);
  });

  test("afternoon time and missing code", () => {
    const art: ReminderClass = {
      ...psych,
      classId: "c-art",
      subject: "Drawing",
      code: "",
      meetings: [{ day: 0, start: 13 * 60 + 5, end: 14 * 60 }],
    };
    const r = due([art], "2026-11-30T17:50:00Z");
    expect(r[0]!.payload.title).toBe("Drawing starts in 15 min · 1:05 pm");
  });

  test("class just after midnight New York is found from the evening before", () => {
    const late: ReminderClass = {
      ...psych,
      meetings: [{ day: 1, start: 5, end: 60 }], // Tue 12:05 am
    };
    // Mon 2026-11-30 23:50 EST = 2026-12-01T04:50Z.
    const r = due([late], "2026-12-01T04:50:00Z");
    expect(r).toHaveLength(1);
    expect(r[0]!.startsAt).toBe("2026-12-01T05:05:00.000Z");
  });

  test("classes toggle off stops class reminders", () => {
    const settings = new Map([["u1", { classes: false }]]);
    expect(
      computeDueReminders({ classes: [psych], settings, now: at("2026-11-30T14:15:00Z") }),
    ).toHaveLength(0);
  });

  test("classes toggle on (or no settings) sends class reminders", () => {
    const settings = new Map([["u1", { classes: true }]]);
    const r = computeDueReminders({ classes: [psych], settings, now: at("2026-11-30T14:15:00Z") });
    expect(r.map((x) => x.kind)).toEqual(["class"]);
  });

  test("classStartsSoon only looks ahead ~16 minutes", () => {
    expect(classStartsSoon(psych, at("2026-11-30T14:00:00Z"))).toHaveLength(0);
    expect(classStartsSoon(psych, at("2026-11-30T14:20:00Z"))).toHaveLength(1);
  });
});

describe("dedupe keys", () => {
  test("same reminder on consecutive ticks has the same key", () => {
    const a = due([psych], "2026-11-30T14:15:00Z")[0]!;
    const b = due([psych], "2026-11-30T14:16:00Z")[0]!;
    expect(reminderKey(a)).toBe(reminderKey(b));
    const c = due([psych], "2026-11-30T14:25:00Z")[0]!;
    expect(reminderKey(c)).not.toBe(reminderKey(a));
  });

  test("duplicate input rows produce one reminder", () => {
    expect(due([psych, psych], "2026-11-30T14:15:00Z")).toHaveLength(1);
  });

  test("different students get separate reminders", () => {
    const r = due([psych, { ...psych, userId: "u2" }], "2026-11-30T14:15:00Z");
    expect(r.map((x) => x.userId).sort()).toEqual(["u1", "u2"]);
  });

  test("key normalises the instant", () => {
    expect(
      reminderKey({
        userId: "u",
        kind: "class",
        refId: "c",
        startsAt: "2026-11-30T16:00:00-05:00",
        offsetMin: 5,
      }),
    ).toBe("u|class|c|2026-11-30T21:00:00.000Z|5");
  });
});

describe("notification tags (show every time)", () => {
  test("15- and 5-minute reminders of one meeting have different tags but one meetingKey", () => {
    const r15 = due([psych], "2026-11-30T14:15:00Z")[0]!;
    const r5 = due([psych], "2026-11-30T14:25:00Z")[0]!;
    expect(r15.payload.tag).toBe("class:c-psych:2026-11-30T14:30:00.000Z:15");
    expect(r5.payload.tag).toBe("class:c-psych:2026-11-30T14:30:00.000Z:5");
    expect(r15.payload.meetingKey).toBe("class:c-psych:2026-11-30T14:30:00.000Z");
    expect(r5.payload.meetingKey).toBe(r15.payload.meetingKey);
  });

  test("repeated sends of the same reminder share a tag", () => {
    const a = due([psych], "2026-11-30T14:15:00Z")[0]!;
    const b = due([psych], "2026-11-30T14:16:00Z")[0]!;
    expect(a.payload.tag).toBe(b.payload.tag);
  });

  test("other meetings and classes get other meeting keys", () => {
    const mon = due([psych], "2026-11-30T14:15:00Z")[0]!;
    const wed = due([psych], "2026-12-02T14:15:00Z")[0]!;
    const other = due([{ ...psych, classId: "c-other" }], "2026-11-30T14:15:00Z")[0]!;
    expect(wed.payload.meetingKey).not.toBe(mon.payload.meetingKey);
    expect(other.payload.meetingKey).not.toBe(mon.payload.meetingKey);
  });

  test("every test notification has a unique tag", () => {
    const t = at("2026-12-01T10:00:00Z");
    const tags = new Set([testPayload(t).tag, testPayload(t).tag, testPayload().tag]);
    expect(tags.size).toBe(3);
    for (const tag of tags) expect(tag).toMatch(/^test:\d+:/);
    expect(testPayload(t).tag.startsWith(`test:${t.getTime()}:`)).toBe(true);
    expect(testPayload(t).meetingKey).toBeUndefined();
  });
});

describe("formatting", () => {
  test("clock times", () => {
    expect(formatClockTime(at("2026-11-30T05:00:00Z"))).toBe("12:00 am");
    expect(formatClockTime(at("2026-11-30T17:00:00Z"))).toBe("12:00 pm");
    expect(formatClockTime(at("2026-07-01T13:30:00Z"))).toBe("9:30 am");
  });
  test("class text", () => {
    expect(classReminderText("Calc", "MATH-UA 121", at("2026-11-30T14:30:00Z"), 5)).toBe(
      "Calc starts in 5 min · 9:30 am · MATH-UA 121",
    );
  });
});

describe("skipped dates (Albert holidays)", () => {
  // Fundamental Algorithms from the fixture: Mon 4:55–6:55 pm, Oct 12 and Nov 30 skipped.
  const alg: ReminderClass = {
    userId: "u1",
    classId: "c-alg",
    subject: "Fundamental Algorithms",
    code: "CSCI-GA 1170",
    meetings: [{ day: 0, start: 16 * 60 + 55, end: 18 * 60 + 55, location: "Warren Weaver 109" }],
    startDate: "2026-09-04",
    endDate: "2026-12-14",
    skipDates: ["2026-10-12", "2026-11-30"],
  };
  test("no class reminder on a skipped date", () => {
    // Mon Nov 30, 4:40 pm EST = 21:40Z (T-15).
    expect(classStartsSoon(alg, at("2026-11-30T21:40:00Z"))).toEqual([]);
    expect(due([alg], "2026-11-30T21:40:00Z")).toHaveLength(0);
    expect(due([alg], "2026-11-30T21:50:00Z")).toHaveLength(0);
    // Mon Oct 12, 4:40 pm EDT = 20:40Z.
    expect(due([alg], "2026-10-12T20:40:00Z")).toHaveLength(0);
  });
  test("reminders still go out on the other weeks", () => {
    // Mon Dec 7, 4:40 pm EST.
    const r = due([alg], "2026-12-07T21:40:00Z");
    expect(r).toHaveLength(1);
    expect(r[0]!.offsetMin).toBe(15);
    expect(r[0]!.startsAt).toBe("2026-12-07T21:55:00.000Z");
    // Without skipped dates Nov 30 would have one.
    expect(due([{ ...alg, skipDates: [] }], "2026-11-30T21:40:00Z")).toHaveLength(1);
  });
});
