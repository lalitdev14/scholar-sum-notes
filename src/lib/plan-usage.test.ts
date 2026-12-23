import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import {
  PLANS_MIGRATION_FILE,
  PLUS_MIGRATION_FILE,
  TRIAL_MIGRATION_FILE,
} from "./missing-migration";
import { PLANS } from "./plan-constants";
import { planFeatures, proPlusAdds, type PlanLimits } from "./plan-limits";
import {
  FREE_SUMMARIES_PER_WEEK,
  planNow,
  PRO_SUMMARIES_PER_DAY,
  TRIAL_DAYS,
  tierOf,
  trialDaysLeft,
  trialLabel,
  type MyPlan,
} from "./plan-usage";

const HOUR = 3_600_000;
const end = Date.parse("2026-12-30T12:00:00Z");
const onTrial: MyPlan = {
  plan: "pro",
  tier: "pro",
  summariesUsedThisWeek: 5,
  freeSummariesPerWeek: 3,
  requestedPlan: null,
  canRequestPro: true,
  canRequestProPlus: true,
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
    expect(planNow(onTrial, end)).toMatchObject({
      plan: "free",
      tier: "free",
      trialEndsAt: null,
    });
  });
  it("Pro from an admin, Free and older stored answers have no trial", () => {
    for (const plan of [null, undefined, { ...onTrial, trialEndsAt: null }]) {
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
    tutor: { free: 20, pro: 200, pro_plus: 600 },
    study: { free: 3, pro: 10, pro_plus: 30, freeUnit: "cards" },
    trial: true,
    proPlus: true,
  };
  const text = (l?: PlanLimits) => {
    const f = planFeatures(l);
    return { free: f.free.join("\n"), pro: f.pro.join("\n"), plus: f.pro_plus.join("\n") };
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
    for (const l of [undefined, { tutor: null, study: null, trial: false, proPlus: false }]) {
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
  it("Pro Plus: everything in Pro, and only its tutor and Study limits", () => {
    expect(text(limits).plus.split("\n")).toEqual([
      "Everything in Pro",
      "Concept tutor: 600 messages a day",
      "Study mode: make cards (up to 20 at a time) or practice tests with AI 30 times a day",
    ]);
    expect(text({ ...limits, study: null }).plus).not.toContain("Study");
    expect(text({ ...limits, tutor: null, study: null }).plus).toBe("Everything in Pro");
    expect(text(limits).plus).not.toMatch(/summar|handwrit|transcri/i);
    expect(proPlusAdds(limits)).toBe("the concept tutor and Study mode");
    expect(proPlusAdds({ ...limits, tutor: null })).toBe("Study mode");
    expect(proPlusAdds({ ...limits, tutor: null, study: null })).toBeNull();
  });
});

describe("Pro Plus", () => {
  it("is told apart from Pro, and never counts without Pro", () => {
    expect(tierOf({ plan: "pro", tier: "pro_plus" })).toBe("pro_plus");
    expect(tierOf({ plan: "pro", tier: "pro" })).toBe("pro");
    expect(tierOf({ plan: "free", tier: "pro_plus" })).toBe("free");
    // The database before the Pro Plus SQL file, and anything unknown.
    expect(tierOf({ plan: "pro" })).toBe("pro");
    expect(tierOf({ plan: "pro_plus" })).toBe("free");
    expect(tierOf({})).toBe("free");
  });
  it("an answer kept on the device from before Pro Plus gets its tier", () => {
    const { tier: _tier, ...kept } = { ...onTrial, trialEndsAt: null };
    expect(planNow(kept as MyPlan).tier).toBe("pro");
    expect(planNow({ ...kept, plan: "free" } as MyPlan).tier).toBe("free");
  });
  it("the names and prices", () => {
    expect(PLANS.pro).toMatchObject({ name: "Pro", price: "$4.99" });
    expect(PLANS.pro_plus).toMatchObject({ name: "Pro Plus", price: "$9.99" });
  });
  it("the SQL file keeps the trial length and the free summaries", () => {
    const sql = readFileSync(PLUS_MIGRATION_FILE, "utf8");
    expect(sql).toContain(`'free_summaries_per_week', ${FREE_SUMMARIES_PER_WEEK},`);
    expect(sql).toContain(`interval '${TRIAL_DAYS * 24} hours' INTO v_ends`);
  });
});
