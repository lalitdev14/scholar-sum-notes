import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { PLANS_MIGRATION_FILE, TRIAL_MIGRATION_FILE } from "./missing-migration";
import { planFeatures, type PlanLimits } from "./plan-limits";
import {
  FREE_SUMMARIES_PER_WEEK,
  planNow,
  PRO_SUMMARIES_PER_DAY,
  TRIAL_DAYS,
  trialDaysLeft,
  trialLabel,
  type MyPlan,
} from "./plan-usage";

const HOUR = 3_600_000;
const end = Date.parse("2026-12-30T12:00:00Z");
const onTrial: MyPlan = {
  plan: "pro",
  summariesUsedThisWeek: 5,
  freeSummariesPerWeek: 3,
  proRequested: false,
  canRequestPro: true,
  trialEndsAt: "2026-12-30T12:00:00Z",
};

describe("Pro trial", () => {
  it("counts the days left, the one that has begun included", () => {
    const left = (hoursBefore: number) => trialDaysLeft(onTrial, end - hoursBefore * HOUR);
    expect([168, 167, 48.01, 48, 24.01, 24, 0.01].map(left)).toEqual([7, 7, 3, 2, 2, 1, 1]);
    // A device clock that is behind never shows more than the whole trial.
    expect(left(500)).toBe(TRIAL_DAYS);
    expect(trialLabel(onTrial, end - 30 * HOUR)).toBe("Pro trial: 2 days left");
    expect(trialLabel(onTrial, end - HOUR)).toBe("Pro trial: 1 day left");
  });
  it("is over at its end, also for an answer kept on the device", () => {
    expect(trialDaysLeft(onTrial, end)).toBeNull();
    expect(planNow(onTrial, end - 1)).toBe(onTrial);
    expect(planNow(onTrial, end)).toMatchObject({ plan: "free", trialEndsAt: null });
  });
  it("Pro from an admin, Free and older stored answers have no trial", () => {
    for (const plan of [null, undefined, { ...onTrial, trialEndsAt: null }, {} as MyPlan]) {
      expect(trialLabel(plan, end)).toBeNull();
      expect(planNow(plan, end)).toBe(plan as never);
    }
  });
});

describe("the numbers match the SQL files", () => {
  it("summaries and trial length", () => {
    const plans = readFileSync(PLANS_MIGRATION_FILE, "utf8");
    const trial = readFileSync(TRIAL_MIGRATION_FILE, "utf8");
    expect(plans).toContain(`v_daily int := ${PRO_SUMMARIES_PER_DAY};`);
    expect(trial).toContain(`'free_summaries_per_week', ${FREE_SUMMARIES_PER_WEEK},`);
    const hours = [...trial.matchAll(/interval '(\d+) hours'/g)].map((m) => Number(m[1]));
    expect(new Set(hours)).toEqual(new Set([TRIAL_DAYS * 24]));
  });
});

describe("what each plan includes", () => {
  const limits: PlanLimits = {
    tutor: { free: 20, pro: 200 },
    study: { free: 3, pro: 10, freeUnit: "cards" },
    trial: true,
  };
  const text = (l?: PlanLimits) => {
    const f = planFeatures(l);
    return { free: f.free.join("\n"), pro: f.pro.join("\n") };
  };
  it("uses the numbers it is given", () => {
    const { free, pro } = text(limits);
    expect(free).toContain("3 AI note summaries a week");
    expect(free).toContain("20 messages a day");
    expect(free).toContain("3 AI cards a day");
    expect(pro).toContain("up to 20 a day");
    expect(pro).toContain("200 messages a day");
    expect(pro).toContain("10 times a day");
    expect(pro).toContain("first 7 days");
  });
  it("leaves out what is off, or not known yet", () => {
    for (const l of [undefined, { tutor: null, study: null, trial: false }]) {
      const { free, pro } = text(l);
      expect(free + pro).not.toMatch(/study mode|tutor|first 7 days/i);
      expect(free).toContain("3 AI note summaries a week");
    }
  });
  it("0 cards, one card, and the older way of counting", () => {
    const free = (over: object) =>
      text({ ...limits, study: { ...limits.study!, ...over } })
        .free.split("\n")
        .at(-1);
    expect(free({ free: 0 })).toBe("Study mode: write and review your own cards");
    expect(free({ free: 1 })).toContain("1 AI card a day");
    expect(free({ freeUnit: "generations" })).toContain("cards or practice tests with AI 3 times");
  });
});
