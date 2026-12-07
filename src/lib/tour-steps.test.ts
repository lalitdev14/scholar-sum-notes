import { describe, expect, test } from "bun:test";
import {
  NEW_ACCOUNT_DAYS,
  NO_CLASS_STEP,
  TOUR_STEPS,
  buildTourSteps,
  isTourDone,
  nextIndex,
  pageOfPath,
  pathOfPage,
  placeTooltip,
  shouldAutoStartTour,
  stepCounter,
  tourDoneMetadata,
  visiblePart,
} from "./tour-steps";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-07T12:00:00Z");

describe("step list", () => {
  test("12 steps in the order of the requirement", () => {
    expect(TOUR_STEPS.map((s) => s.id)).toEqual([
      "welcome",
      "subjects",
      "next-lecture",
      "classes",
      "class-timer",
      "notes",
      "handwriting",
      "slides",
      "summary",
      "transcribe",
      "offline",
      "done",
    ]);
  });

  test("pages only move forward: home, then dashboard, then the class page", () => {
    const order = { home: 0, dashboard: 1, class: 2 };
    const pages = TOUR_STEPS.map((s) => order[s.page]);
    expect(pages).toEqual([...pages].sort((a, b) => a - b));
  });

  test("every step has a short title and 1-2 sentence body", () => {
    for (const s of [...TOUR_STEPS, NO_CLASS_STEP]) {
      expect(s.title.length).toBeGreaterThan(0);
      expect(s.title.length).toBeLessThan(40);
      const sentences = s.body.split(/[.!?](\s|$)/).filter((x) => x.trim().length > 1);
      expect(sentences.length).toBeGreaterThanOrEqual(1);
      expect(sentences.length).toBeLessThanOrEqual(3);
    }
  });

  test("step ids are unique", () => {
    const ids = TOUR_STEPS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("tab switches only on class page steps", () => {
    for (const s of TOUR_STEPS) if (s.tab) expect(s.page).toBe("class");
  });
});

describe("buildTourSteps", () => {
  test("with a class: all steps", () => {
    expect(buildTourSteps(true)).toEqual([...TOUR_STEPS]);
  });

  test("without a class: class page steps fold into one explanation, no class page visit", () => {
    const steps = buildTourSteps(false);
    expect(steps.map((s) => s.id)).toEqual([
      "welcome",
      "subjects",
      "next-lecture",
      "classes",
      "inside-a-class",
      "offline",
      "done",
    ]);
    expect(steps.some((s) => s.page === "class")).toBe(false);
    expect(steps.find((s) => s.id === "inside-a-class")?.targets).toBeUndefined();
  });

  test("does not mutate the shared list", () => {
    buildTourSteps(false);
    expect(TOUR_STEPS.find((s) => s.id === "done")?.page).toBe("class");
  });
});

describe("navigation helpers", () => {
  test("counter", () => {
    expect(stepCounter(2, 12)).toBe("3 of 12");
  });

  test("next / back", () => {
    expect(nextIndex(0, 1, 12)).toBe(1);
    expect(nextIndex(5, -1, 12)).toBe(4);
    expect(nextIndex(0, -1, 12)).toBe(0);
    expect(nextIndex(11, 1, 12)).toBeNull();
  });

  test("pages and paths", () => {
    expect(pageOfPath("/")).toBe("home");
    expect(pageOfPath("/dashboard")).toBe("dashboard");
    expect(pageOfPath("/class/abc-123")).toBe("class");
    expect(pageOfPath("/profile")).toBeNull();
    expect(pathOfPage("home", null)).toBe("/");
    expect(pathOfPage("class", "c1")).toBe("/class/c1");
    expect(pathOfPage("class", null)).toBe("/dashboard");
  });
});

describe("persistence and auto-start", () => {
  const newUser = { created_at: new Date(NOW - 2 * DAY).toISOString(), user_metadata: {} };

  test("new student without tour_done_at: auto-start", () => {
    expect(shouldAutoStartTour(newUser, NOW)).toBe(true);
  });

  test("finished or skipped (account metadata): no auto-start", () => {
    const done = { ...newUser, user_metadata: tourDoneMetadata(new Date(NOW)) };
    expect(isTourDone(done)).toBe(true);
    expect(shouldAutoStartTour(done, NOW)).toBe(false);
  });

  test("finished on this device (account not updated yet): no auto-start", () => {
    expect(shouldAutoStartTour(newUser, NOW, true)).toBe(false);
  });

  test("existing students (older accounts) don't get it by themselves", () => {
    const old = { created_at: new Date(NOW - (NEW_ACCOUNT_DAYS + 1) * DAY).toISOString() };
    expect(shouldAutoStartTour(old, NOW)).toBe(false);
  });

  test("missing user or creation date: no auto-start", () => {
    expect(shouldAutoStartTour(null, NOW)).toBe(false);
    expect(shouldAutoStartTour({ user_metadata: {} }, NOW)).toBe(false);
  });

  test("metadata is an ISO timestamp under tour_done_at", () => {
    expect(tourDoneMetadata(new Date(NOW))).toEqual({ tour_done_at: "2026-12-07T12:00:00.000Z" });
    expect(isTourDone({ user_metadata: { tour_done_at: "" } })).toBe(false);
  });
});

describe("placeTooltip", () => {
  const vp = { width: 390, height: 844 };
  const tip = { width: 340, height: 200 };
  const inside = (p: { top: number; left: number }) =>
    p.left >= 12 &&
    p.top >= 12 &&
    p.left + tip.width <= vp.width - 12 &&
    p.top + tip.height <= vp.height - 12;

  test("centred without a target", () => {
    const p = placeTooltip(null, tip, vp);
    expect(p.placement).toBe("center");
    expect(p.left).toBe(25);
    expect(p.top).toBe(322);
  });

  test("below the target when there's room, clamped horizontally", () => {
    const p = placeTooltip({ top: 20, left: 340, width: 40, height: 30 }, tip, vp);
    expect(p.placement).toBe("bottom");
    expect(p.top).toBe(62);
    expect(inside(p)).toBe(true);
  });

  test("above when there is no room below", () => {
    const p = placeTooltip({ top: 700, left: 10, width: 100, height: 40 }, tip, vp);
    expect(p.placement).toBe("top");
    expect(inside(p)).toBe(true);
  });

  test("a target taller than the screen: tooltip still fully on screen", () => {
    const p = placeTooltip({ top: 0, left: 0, width: 390, height: 844 }, tip, vp);
    expect(inside(p)).toBe(true);
  });

  test("beside the target on wide screens when above and below don't fit", () => {
    const p = placeTooltip({ top: 100, left: 40, width: 500, height: 600 }, tip, {
      width: 1280,
      height: 800,
    });
    expect(p.placement).toBe("right");
    expect(p.left).toBe(552);
  });

  test("never off-screen across many targets at 390 px", () => {
    for (let top = -200; top < 1000; top += 37)
      for (let left = -50; left < 400; left += 29) {
        const p = placeTooltip({ top, left, width: 120, height: 90 }, tip, vp);
        expect(inside(p)).toBe(true);
      }
  });

  test("visiblePart clips to the viewport", () => {
    expect(visiblePart({ top: -10, left: 0, width: 100, height: 50 }, vp)).toEqual({
      top: 0,
      left: 0,
      width: 100,
      height: 40,
    });
    expect(visiblePart({ top: 900, left: 0, width: 10, height: 10 }, vp)).toBeNull();
  });
});
