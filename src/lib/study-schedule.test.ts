import { describe, expect, test } from "bun:test";
import {
  advanceQueue,
  applyRating,
  daysUntilDue,
  dueLabel,
  EASE_MIN,
  INTERVAL_MAX_DAYS,
  intervalLabel,
  isDue,
  localDay,
  NEW_SCHEDULE,
  previewDays,
  replayReviews,
  sessionOrder,
  type Rating,
  type ReviewEvent,
  type Schedule,
} from "./study-schedule";

const DAY = "2026-12-23";

/** Rates the card on each day it falls due. */
function study(ratings: Rating[], start = DAY): Schedule[] {
  const states: Schedule[] = [];
  let s: Schedule = NEW_SCHEDULE;
  for (const r of ratings) {
    s = applyRating(s, r, s.due_on ?? start);
    states.push(s);
  }
  return states;
}

describe("scheduler", () => {
  test("a new card is due, and its first success sets 1 / 2 / 4 days", () => {
    expect(isDue(NEW_SCHEDULE, DAY)).toBe(true);
    expect(previewDays(NEW_SCHEDULE, DAY)).toEqual({ 1: 0, 2: 1, 3: 2, 4: 4 });
  });

  test("intervals grow with each success and stop at 180 days", () => {
    const days = study([3, 3, 3, 3, 3, 3, 3, 3]).map((s) => s.interval_days);
    expect(days).toEqual([2, 5, 13, 33, 83, 180, 180, 180]);
  });

  test("every button gives at least as long as the one before it, for any card", () => {
    for (let interval = 1; interval <= INTERVAL_MAX_DAYS; interval++)
      for (const ease of [1300, 1450, 2500, 3000]) {
        const card = { reps: 3, lapses: 0, ease, interval_days: interval, due_on: DAY };
        const p = previewDays(card, DAY);
        expect(p[1]).toBe(0);
        expect(p[2]).toBeGreaterThan(Math.min(interval, INTERVAL_MAX_DAYS - 1));
        expect(p[3]).toBeGreaterThanOrEqual(p[2]);
        expect(p[4]).toBeGreaterThanOrEqual(p[3]);
        expect(p[4]).toBeLessThanOrEqual(INTERVAL_MAX_DAYS);
      }
  });

  test("Again keeps the card due today and restarts the interval", () => {
    const learned = study([3, 3, 3]).at(-1)!;
    const again = applyRating(learned, 1, learned.due_on!);
    expect(again).toMatchObject({ reps: 0, lapses: 1, ease: 2300, due_on: learned.due_on });
    expect(isDue(again, learned.due_on!)).toBe(true);
    expect(applyRating(again, 3, learned.due_on!).interval_days).toBe(2);
  });

  test("Again on a card still being learned costs no ease", () => {
    const s = [1, 1, 1].reduce<Schedule>((c, r) => applyRating(c, r as Rating, DAY), NEW_SCHEDULE);
    expect(s).toMatchObject({ ease: 2500, lapses: 0, due_on: DAY });
  });

  test("ease never drops below the floor", () => {
    const states = study([3, 1, 3, 1, 3, 1, 3, 1, 3, 1, 3, 1, 3, 1, 3, 1, 3, 2, 2, 2]);
    expect(Math.min(...states.map((s) => s.ease))).toBe(EASE_MIN);
  });

  test("a success before the card is due changes nothing", () => {
    const s = applyRating(NEW_SCHEDULE, 3, DAY);
    expect(applyRating(s, 4, DAY)).toBe(s);
    expect(applyRating(s, 3, "2026-12-24")).toBe(s);
    expect(applyRating(s, 3, "2026-12-25").interval_days).toBe(5);
  });
});

describe("reviews from several devices", () => {
  const review = (id: string, rating: Rating, at: string): ReviewEvent => ({
    id,
    rating,
    reviewed_at: at,
    review_day: at.slice(0, 10),
  });

  test("the state doesn't depend on the order reviews arrive in", () => {
    const all = [
      review("a", 3, "2026-12-01T10:00:00Z"),
      review("b", 3, "2026-12-03T10:00:00Z"),
      review("c", 1, "2026-12-08T10:00:00Z"),
      review("d", 2, "2026-12-08T10:05:00Z"),
      review("e", 4, "2026-12-08T10:05:00Z"),
    ];
    const want = replayReviews(all);
    for (let i = 0; i < 50; i++)
      expect(replayReviews([...all].sort(() => Math.random() - 0.5))).toEqual(want);
  });

  test("the same card rated on two devices on one day counts once", () => {
    const one = replayReviews([review("a", 3, "2026-12-01T10:00:00Z")]);
    const two = replayReviews([
      review("a", 3, "2026-12-01T10:00:00Z"),
      review("b", 3, "2026-12-01T18:00:00Z"),
    ]);
    expect(two).toEqual(one);
  });
});

describe("due day", () => {
  test("is the student's local day, not the UTC day", () => {
    const at = new Date("2026-12-24T03:30:00Z");
    expect(localDay(at, "America/New_York")).toBe("2026-12-23");
    expect(localDay(at, "Asia/Tokyo")).toBe("2026-12-24");
    const card = { due_on: "2026-12-24" };
    expect(isDue(card, localDay(at, "America/New_York"))).toBe(false);
    expect(isDue(card, localDay(at, "Asia/Tokyo"))).toBe(true);
  });

  test("changes exactly at local midnight", () => {
    const ny = "America/New_York";
    expect(localDay(new Date("2026-12-24T04:59:59Z"), ny)).toBe("2026-12-23");
    expect(localDay(new Date("2026-12-24T05:00:00Z"), ny)).toBe("2026-12-24");
  });

  test("daylight saving changes don't move the due day", () => {
    const ny = "America/New_York";
    // 8 March 2026 has 23 hours, 1 November 2026 has 25.
    for (const [late, due] of [
      ["2026-03-08T04:30:00Z", "2026-03-09"], // 23:30 on 7 March
      ["2026-11-01T03:30:00Z", "2026-11-02"], // 23:30 on 31 October
    ] as const) {
      const s = applyRating(NEW_SCHEDULE, 3, localDay(new Date(late), ny));
      expect(s.due_on).toBe(due);
      expect(daysUntilDue(s, localDay(new Date(late), ny))).toBe(2);
    }
    expect(isDue({ due_on: "2026-11-02" }, localDay(new Date("2026-11-02T04:59:00Z"), ny))).toBe(
      false,
    );
    expect(isDue({ due_on: "2026-11-02" }, localDay(new Date("2026-11-02T05:00:00Z"), ny))).toBe(
      true,
    );
  });
});

describe("session", () => {
  test("Again brings the card back after three others, or straight away when it's the last", () => {
    expect(advanceQueue(["a", "b", "c", "d", "e"], 1)).toEqual(["b", "c", "d", "a", "e"]);
    expect(advanceQueue(["a", "b"], 1)).toEqual(["b", "a"]);
    expect(advanceQueue(["a"], 1)).toEqual(["a"]);
    expect(advanceQueue(["a", "b"], 3)).toEqual(["b"]);
  });

  test("overdue cards come first, then new ones; cards not due are left out", () => {
    const card = (id: string, due_on: string | null, created_at = "2026-12-01") => ({
      ...NEW_SCHEDULE,
      id,
      due_on,
      created_at,
    });
    const order = sessionOrder(
      [
        card("new2", null, "2026-12-03"),
        card("later", "2026-12-24"),
        card("new1", null, "2026-12-02"),
        card("today", DAY),
        card("old", "2026-12-01"),
      ],
      DAY,
    );
    expect(order.map((c) => c.id)).toEqual(["old", "today", "new1", "new2"]);
  });

  test("labels", () => {
    expect([0, 1, 12, 33, 83, 180].map(intervalLabel)).toEqual([
      "Now",
      "1 day",
      "12 days",
      "5 weeks",
      "3 months",
      "6 months",
    ]);
    expect([0, 1, 5].map(dueLabel)).toEqual(["today", "tomorrow", "in 5 days"]);
  });
});
