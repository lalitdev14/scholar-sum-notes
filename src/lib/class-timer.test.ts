import { describe, expect, test } from "bun:test";
import { parseMeetingText } from "./meeting-times";
import { zonedTimeToUtc, type ScheduledClass } from "./next-lecture";
import { classTimerState, clockParts, formatClock, shortDuration } from "./class-timer";

// Fundamental algorithm: Mondays 4:55–6:55 pm, Fall 2026.
const algo = (extra: Partial<ScheduledClass> = {}): ScheduledClass => ({
  classId: "c1",
  name: "Fundamental algorithm",
  meetings: parseMeetingText("M 4:55-6:55p"),
  startDate: "2026-09-02",
  endDate: "2026-12-14",
  ...extra,
});

/** A New York wall-clock instant. */
const ny = (y: number, m: number, d: number, h: number, min: number, s = 0) =>
  new Date(zonedTimeToUtc({ y, m, d }, h * 60 + min).getTime() + s * 1000);

describe("classTimerState", () => {
  test("none: no class or no meetings", () => {
    expect(classTimerState(null, ny(2026, 11, 30, 17, 0)).kind).toBe("none");
    expect(classTimerState(algo({ meetings: [] }), ny(2026, 11, 30, 17, 0)).kind).toBe("none");
  });

  test("during: minutes left and progress", () => {
    // Mon Nov 30 2026, 5:55 pm: 60 of 120 minutes gone.
    const s = classTimerState(algo(), ny(2026, 11, 30, 17, 55));
    expect(s.kind).toBe("during");
    if (s.kind !== "during") return;
    expect(s.label).toBe("60 min left");
    expect(s.progress).toBeCloseTo(0.5, 5);
    expect(s.lastMinutes).toBe(false);
    expect(s.spoken).toBe("60 minutes left in class");
  });

  test("during: last 5 minutes get the accent", () => {
    const s = classTimerState(algo(), ny(2026, 11, 30, 18, 51));
    expect(s.kind === "during" && s.lastMinutes).toBe(true);
    expect(s.kind === "during" && s.label).toBe("4 min left");
    const at5 = classTimerState(algo(), ny(2026, 11, 30, 18, 50));
    expect(at5.kind === "during" && at5.lastMinutes && at5.label).toBe("5 min left");
    const at6 = classTimerState(algo(), ny(2026, 11, 30, 18, 49));
    expect(at6.kind === "during" && at6.lastMinutes).toBe(false);
  });

  test("during: final minute shows seconds", () => {
    const s = classTimerState(algo(), ny(2026, 11, 30, 18, 54, 15));
    expect(s.kind === "during" && s.label).toBe("45 s left");
    expect(s.kind === "during" && s.spoken).toBe("Less than a minute left in class");
  });

  test("at the end it switches to the next meeting", () => {
    const s = classTimerState(algo(), ny(2026, 11, 30, 18, 55));
    expect(s.kind).toBe("before");
    if (s.kind !== "before") return;
    expect(s.start.getTime()).toBe(ny(2026, 12, 7, 16, 55).getTime());
    expect(s.label).toBe("Next: Mon, Dec 7 · 4:55 pm · in 6 d 22 h");
  });

  test("before: next meeting in days and hours", () => {
    // Sat Nov 28, 3:55 pm → Mon 4:55 pm = 2 d 1 h.
    const s = classTimerState(algo(), ny(2026, 11, 28, 15, 55));
    expect(s.kind === "before" && s.label).toBe("Next: Mon 4:55 pm · in 2 d 1 h");
    expect(s.kind === "before" && s.soon).toBe(false);
    expect(s.kind === "before" && s.when).toBe("Mon 4:55 pm");
    expect(s.kind === "before" && s.until).toBe((2 * 24 + 1) * 3600);
  });

  test("before: within an hour reads 'Starts in'", () => {
    const s = classTimerState(algo(), ny(2026, 11, 30, 16, 32));
    expect(s.kind === "before" && s.label).toBe("Starts in 23 min");
    expect(s.kind === "before" && s.soon).toBe(true);
    expect(s.kind === "before" && s.when).toBe("Mon 4:55 pm");
    const sec = classTimerState(algo(), ny(2026, 11, 30, 16, 54, 20));
    expect(sec.kind === "before" && sec.label).toBe("Starts in 40 s");
  });

  test("skip dates are respected", () => {
    const s = classTimerState(algo({ skipDates: ["2026-11-30"] }), ny(2026, 11, 30, 17, 30));
    expect(s.kind).toBe("before");
    expect(s.kind === "before" && s.start.getTime()).toBe(ny(2026, 12, 7, 16, 55).getTime());
  });

  test("before the term starts", () => {
    const s = classTimerState(algo({ startDate: "2026-12-07" }), ny(2026, 11, 30, 17, 30));
    expect(s.kind === "before" && s.start.getTime()).toBe(ny(2026, 12, 7, 16, 55).getTime());
  });

  test("after the term: ended", () => {
    expect(classTimerState(algo(), ny(2026, 12, 14, 19, 0)).kind).toBe("ended");
    expect(classTimerState(algo(), ny(2026, 12, 20, 12, 0)).kind).toBe("ended");
  });

  test("DST: across the autumn change the gap is in real hours", () => {
    // Sat Oct 31 4:55 pm EDT → Mon Nov 2 4:55 pm EST = 49 real hours.
    const s = classTimerState(algo(), ny(2026, 10, 31, 16, 55));
    expect(s.kind === "before" && s.label).toBe("Next: Mon 4:55 pm · in 2 d 1 h");
    expect(s.kind === "before" && s.until).toBe(49 * 3600);
  });

  test("DST: during a class right after the change", () => {
    const s = classTimerState(algo(), ny(2026, 11, 2, 17, 55));
    expect(s.kind === "during" && s.label).toBe("60 min left");
  });
});

describe("helpers", () => {
  test("shortDuration", () => {
    expect(shortDuration(23 * 60)).toBe("23 min");
    expect(shortDuration(5 * 3600 + 12 * 60)).toBe("5 h 12 min");
    expect(shortDuration(2 * 86400)).toBe("2 d");
    expect(shortDuration(30)).toBe("1 min");
  });

  test("formatClock uses New York time and the locale", () => {
    const t = ny(2026, 11, 30, 15, 12);
    expect(formatClock(t, "en-US")).toBe("3:12 PM");
    expect(formatClock(t, "en-GB")).toBe("15:12");
  });

  test("clockParts: HH:MM:SS flaps with AM/PM on a 12-hour clock", () => {
    const t = new Date(ny(2026, 11, 30, 15, 12).getTime() + 9_000);
    expect(clockParts(t, "en-US")).toEqual({ digits: "03:12:09", period: "PM" });
    expect(clockParts(t, "en-GB")).toEqual({ digits: "15:12:09", period: null });
  });

  test("clockParts: midnight and noon", () => {
    expect(clockParts(ny(2026, 11, 30, 0, 5), "en-US")).toEqual({
      digits: "12:05:00",
      period: "AM",
    });
    expect(clockParts(ny(2026, 11, 30, 12, 0), "en-US")).toEqual({
      digits: "12:00:00",
      period: "PM",
    });
    expect(clockParts(ny(2026, 11, 30, 0, 5), "en-GB")).toEqual({
      digits: "00:05:00",
      period: null,
    });
  });
});
