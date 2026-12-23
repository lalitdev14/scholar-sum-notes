import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { friendlyError } from "@/lib/utils";
import { MAX_NEW_CARDS } from "./study-content";
import {
  DEFAULT_STUDY_SETTINGS,
  STUDY_BOUNDS,
  STUDY_OFF,
  STUDY_RESTING,
  StudySettingsInput,
  aiCardsLeft,
  normalizeStudySettings,
  studyAccessFrom,
  studySettingsFromRow,
  studySettingsToRow,
  studyView,
  type StudyAccess,
} from "./study-settings";
import { loadStudyAccess, missingStudyFile, withStudyCharge } from "./study-settings.server";
import {
  PLANS_MIGRATION_FILE,
  PLUS_MIGRATION_FILE,
  STUDY_MIGRATION_FILE,
  TRIAL_MIGRATION_FILE,
} from "./missing-migration";

const form = (over: object = {}) =>
  normalizeStudySettings(
    StudySettingsInput.parse({
      enabled: true,
      daily: { free: "3", pro: "10" },
      siteDaily: "200",
      siteUnlimited: false,
      ...over,
    }),
  );

describe("study settings", () => {
  it("defaults: off for students, 3 Free, 10 Pro, 200 for the site", () => {
    expect(studySettingsFromRow(null)).toEqual({
      enabled: false,
      daily: { free: 3, pro: 10, pro_plus: 30 },
      siteDaily: 200,
      siteUnlimited: false,
    });
  });
  it("an empty or bad site limit means the default, never no limit", () => {
    for (const siteDaily of ["", null, undefined, "abc"])
      expect(form({ siteDaily })).toMatchObject({ siteDaily: 200, siteUnlimited: false });
    expect(form({ siteUnlimited: true }).siteUnlimited).toBe(true);
  });
  it("clamps numbers to the bounds", () => {
    expect(form({ daily: { free: "500", pro: "5000" }, siteDaily: 1e9 })).toMatchObject({
      daily: { free: 100, pro: 100 },
      siteDaily: 10_000,
    });
    // 0 for Free is a choice (AI cards are Pro only); Pro always has at least 1.
    expect(form({ daily: { free: "0", pro: 0 } }).daily).toEqual({
      free: 0,
      pro: 1,
      pro_plus: 30,
    });
    expect(form({ daily: { free: "", pro: "" } }).daily).toEqual({
      free: 3,
      pro: 10,
      pro_plus: 30,
    });
  });
  it("survives a round trip through the database row", () => {
    const s = form({ daily: { free: 1, pro: 7 }, siteDaily: 55, siteUnlimited: true });
    expect(studySettingsFromRow(studySettingsToRow(s))).toEqual(s);
  });
  it("Pro Plus: kept, clamped, and only written when its column exists", () => {
    const s = form({ daily: { free: 1, pro: 7, pro_plus: "500" } });
    expect(s.daily.pro_plus).toBe(100);
    expect(studySettingsFromRow(studySettingsToRow(s))).toEqual(s);
    expect("daily_pro_plus" in studySettingsToRow(s, false)).toBe(false);
    expect(studySettingsFromRow(studySettingsToRow(s, false)).daily.pro_plus).toBe(30);
    const sql = readFileSync(PLUS_MIGRATION_FILE, "utf8");
    const { min, max } = STUDY_BOUNDS.dailyProPlus;
    const d = DEFAULT_STUDY_SETTINGS.daily;
    for (const part of [
      `daily_pro_plus integer NOT NULL DEFAULT ${d.pro_plus}\n`,
      `(daily_pro_plus BETWEEN ${min} AND ${max})`,
      `COALESCE(v_settings.daily_free, ${d.free})`,
      `COALESCE(v_settings.daily_pro, ${d.pro})`,
      `COALESCE(v_settings.daily_pro_plus, ${d.pro_plus})`,
    ])
      expect(sql).toContain(part);
  });
  it("the form needs the on/off and no-limit answers", () => {
    expect(StudySettingsInput.safeParse({ daily: {} }).success).toBe(false);
  });
  it("matches the SQL file: defaults, bounds and the text for 'off'", () => {
    const sql = readFileSync(STUDY_MIGRATION_FILE, "utf8");
    const d = DEFAULT_STUDY_SETTINGS;
    const b = STUDY_BOUNDS;
    for (const part of [
      "enabled boolean NOT NULL DEFAULT false",
      `daily_free integer NOT NULL DEFAULT ${d.daily.free}\n`,
      `daily_pro integer NOT NULL DEFAULT ${d.daily.pro}\n`,
      `site_daily integer NOT NULL DEFAULT ${d.siteDaily}\n`,
      `(daily_pro BETWEEN ${b.dailyPro.min} AND ${b.dailyPro.max})`,
      `(site_daily BETWEEN ${b.siteDaily.min} AND ${b.siteDaily.max})`,
      `'${STUDY_OFF.replace("'", "''")}'`,
    ])
      expect(sql).toContain(part);
    expect(sql).not.toContain("FUNCTION public.consume_ai_quota");
    const newer = readFileSync(TRIAL_MIGRATION_FILE, "utf8");
    for (const part of [
      `(daily_free BETWEEN ${b.dailyFree.min} AND ${b.dailyFree.max})`,
      `COALESCE(v_settings.daily_free, ${d.daily.free})`,
      `COALESCE(v_settings.daily_pro, ${d.daily.pro})`,
      `v_cards integer := ${MAX_NEW_CARDS};`,
    ])
      expect(newer).toContain(part);
  });
  it("shows its messages to students as they are", () => {
    for (const text of [STUDY_OFF, STUDY_RESTING])
      expect(friendlyError(new Error(text), "x")).toBe(text);
  });
});

describe("who may use study mode", () => {
  const row = (enabled: boolean, admin: boolean) => ({ enabled, admin, daily_limit: 3 });
  it("students only when it is on, admins always", () => {
    expect(studyAccessFrom(true, row(false, false)).state).toBe("off");
    expect(studyAccessFrom(true, row(true, false))).toMatchObject({ state: "on", dailyLimit: 3 });
    expect(studyAccessFrom(true, row(false, true)).state).toBe("preview");
    expect(studyAccessFrom(true, row(true, true)).state).toBe("on");
  });
  it("the server kill switch wins over everything", () => {
    expect(studyAccessFrom(false, row(true, true)).state).toBe("off");
  });
  it("without the SQL file: off, and admins are told why", () => {
    expect(studyAccessFrom(true, null).state).toBe("off");
    expect(studyAccessFrom(true, null, true).state).toBe("setup");
  });
  it("a strange answer means off", () => {
    expect(studyAccessFrom(true, { enabled: "true", admin: 1 }).state).toBe("off");
  });

  it("knows how many AI cards a Free student has left, also when the day has changed", () => {
    const free = { ...row(true, false), unit: "cards", left: 1, day: "2026-12-23" };
    const left = (over: object, at: string) =>
      aiCardsLeft(studyAccessFrom(true, { ...free, ...over }), new Date(at));
    expect(left({}, "2026-12-23T23:59:59Z")).toBe(1);
    expect(left({}, "2026-12-24T00:00:00Z")).toBe(3);
    expect(left({ left: 0 }, "2026-12-23T10:00:00Z")).toBe(0);
    expect(left({ unit: "generations" }, "2026-12-23T10:00:00Z")).toBeNull();
    // The answer of a database without the Free card limit.
    expect(aiCardsLeft(studyAccessFrom(true, row(true, false)))).toBeNull();
    expect(aiCardsLeft(undefined)).toBeNull();
  });

  const on: StudyAccess = {
    state: "on",
    dailyLimit: 3,
    unit: "generations",
    left: null,
    day: null,
  };
  const view = (over: Partial<Parameters<typeof studyView>[0]>) =>
    studyView({ access: undefined, fresh: false, online: true, failed: false, ...over });
  it("shows nothing while the setting loads, also when an old answer said yes", () => {
    expect(view({})).toBe("checking");
    expect(view({ access: on })).toBe("checking");
  });
  it("follows a fresh answer", () => {
    expect(view({ access: on, fresh: true })).toBe("open");
    expect(view({ access: { ...on, state: "preview" }, fresh: true })).toBe("open");
    expect(view({ access: { ...on, state: "off" }, fresh: true })).toBe("closed");
    expect(view({ access: { ...on, state: "setup" }, fresh: true })).toBe("closed");
  });
  it("uses the old answer offline or when the server can't be asked", () => {
    expect(view({ access: on, online: false })).toBe("open");
    expect(view({ access: on, failed: true })).toBe("open");
    expect(view({ online: false })).toBe("unknown");
    expect(view({ failed: true })).toBe("unknown");
  });
});

/** Answers database calls with `answers`, and records them. */
function fakeDb(answers: Record<string, unknown>) {
  const calls: [string, unknown][] = [];
  const rpc = async (fn: string, args: unknown) => {
    calls.push([fn, args]);
    const a = answers[fn];
    return a instanceof Error ? { data: null, error: a } : { data: a, error: null };
  };
  const from = () => ({
    select: () => ({ eq: async () => ({ data: answers["roles"] ?? [], error: null }) }),
  });
  return { calls, db: { rpc, from } as never };
}

const missing = (fn: string) =>
  Object.assign(new Error(`Could not find the function public.${fn} in the schema cache`), {
    code: "PGRST202",
  });

describe("counting an AI call", () => {
  const day = "2026-12-23";
  const free = {
    study_reserve: { result: "ok", day, unit: "cards", cards: 3 },
    study_settle: true,
  };
  const pro = { ...free, study_reserve: { result: "ok", day, unit: "generations", cards: 20 } };
  const settled = (unit: string, reserved: number, delivered: number) => [
    "study_settle",
    { _user_id: "u", _day: day, _unit: unit, _reserved: reserved, _delivered: delivered },
  ];
  const make = (n: number) => async (max: number) => Array.from({ length: n }, () => max);

  it("counts first, tells the generator its maximum, and settles nothing when all came", async () => {
    const { calls, db } = fakeDb(free);
    expect(await withStudyCharge("u", "cards", make(3), db)).toEqual([3, 3, 3]);
    expect(calls).toEqual([["study_reserve", { _user_id: "u", _kind: "cards" }]]);
  });
  it("gives back the cards a Free student didn't get", async () => {
    const { calls, db } = fakeDb(free);
    await withStudyCharge("u", "cards", make(1), db);
    expect(calls.slice(1)).toEqual([settled("cards", 3, 1)] as never);
  });
  it("a Pro try that worked stays one try, however many cards came", async () => {
    const { calls, db } = fakeDb(pro);
    expect(await withStudyCharge("u", "test", make(5), db)).toHaveLength(5);
    expect(calls.map((c) => c[0])).toEqual(["study_reserve"]);
  });
  it("gives a failed try back once, for the day it was counted, and passes the error on", async () => {
    const fail = async () => {
      throw new Error("no cards");
    };
    for (const [answers, unit, n] of [
      [free, "cards", 3],
      [pro, "generations", 20],
    ] as const) {
      const { calls, db } = fakeDb(answers);
      await expect(withStudyCharge("u", "cards", fail, db)).rejects.toThrow("no cards");
      expect(calls.slice(1)).toEqual([settled(unit, n, 0)] as never);
    }
  });
  it("never runs the AI, and gives nothing back, unless the database said ok", async () => {
    for (const [answer, text] of [
      [{ result: "off" }, STUDY_OFF],
      [{ result: "user_limit", unit: "generations" }, "today's limit"],
      [{ result: "user_limit", unit: "cards" }, "You've used today's AI cards"],
      [{ result: "pro_only" }, "Practice tests made with AI are part of Pro."],
      [{ result: "site_limit" }, "Study mode is resting for today"],
      [null, STUDY_OFF],
      [{ result: "ok" }, STUDY_OFF],
      [{ result: "ok", day, unit: "cards", cards: 0 }, STUDY_OFF],
      [new Error("boom"), "Could not check your AI usage"],
      [missing("plan_info(uuid)"), "Could not check your AI usage"],
    ] as const) {
      const { calls, db } = fakeDb({ study_reserve: answer });
      let ran = false;
      const run = async () => {
        ran = true;
        return [];
      };
      await expect(withStudyCharge("u", "test", run, db)).rejects.toThrow(text);
      expect([ran, calls.length]).toEqual([false, 1]);
    }
  });
  it("before its SQL file has run, counts tries as it did", async () => {
    const old = {
      study_reserve: missing("study_reserve(_kind, _user_id)"),
      study_charge: { result: "ok", day },
      study_refund: true,
    };
    const a = fakeDb(old);
    expect(await withStudyCharge("u", "cards", make(1), a.db)).toEqual([20]);
    expect(a.calls.map((c) => c[0])).toEqual(["study_reserve", "study_charge"]);
    const b = fakeDb(old);
    const fail = async () => {
      throw new Error("no cards");
    };
    await expect(withStudyCharge("u", "test", fail, b.db)).rejects.toThrow("no cards");
    expect(b.calls.at(-1)).toEqual(["study_refund", { _user_id: "u", _day: day }]);
  });
});

describe("loading access", () => {
  const before = process.env["STUDY_ENABLED"];
  afterEach(() => {
    if (before === undefined) delete process.env["STUDY_ENABLED"];
    else process.env["STUDY_ENABLED"] = before;
  });
  it("STUDY_ENABLED=false: off without asking the database", async () => {
    process.env["STUDY_ENABLED"] = "false";
    const { calls, db } = fakeDb({ study_access: { enabled: true, admin: true, daily_limit: 9 } });
    expect((await loadStudyAccess("u", db)).state).toBe("off");
    expect(calls).toEqual([]);
  });
  it("the SQL file hasn't run: off for students, 'setup' for admins", async () => {
    delete process.env["STUDY_ENABLED"];
    expect(
      (await loadStudyAccess("u", fakeDb({ study_access: missing("study_access(_user_id)") }).db))
        .state,
    ).toBe("off");
    const admin = fakeDb({
      study_access: missing("study_access(_user_id)"),
      roles: [{ role: "admin" }],
    });
    const access = await loadStudyAccess("u", admin.db);
    expect(access).toMatchObject({ state: "setup", missingFile: STUDY_MIGRATION_FILE });
  });
  it("a missing table of another file: an admin is told that file, not study mode's", async () => {
    delete process.env["STUDY_ENABLED"];
    const noPlans = Object.assign(new Error('relation "public.user_plans" does not exist'), {
      code: "42P01",
    });
    const { db } = fakeDb({ study_access: noPlans, roles: [{ role: "super_admin" }] });
    expect(await loadStudyAccess("u", db)).toMatchObject({
      state: "setup",
      missingFile: PLANS_MIGRATION_FILE,
    });
    expect(await missingStudyFile("u", db)).toBe(PLANS_MIGRATION_FILE);
  });
  it("an answer without the new fields means the Free card limit's file hasn't run", async () => {
    const old = { enabled: true, admin: false, daily_limit: 3 };
    expect(await missingStudyFile("u", fakeDb({ study_access: old }).db)).toBe(
      TRIAL_MIGRATION_FILE,
    );
    const now = fakeDb({ study_access: { ...old, unit: "cards" } });
    expect(await missingStudyFile("u", now.db)).toBe(PLUS_MIGRATION_FILE);
    const newest = fakeDb({ study_access: { ...old, unit: "cards", tier: "free" } });
    expect(await missingStudyFile("u", newest.db)).toBeNull();
  });
  it("another database error is not mistaken for on", async () => {
    delete process.env["STUDY_ENABLED"];
    const { db } = fakeDb({ study_access: new Error("timeout") });
    await expect(loadStudyAccess("u", db)).rejects.toThrow("timeout");
  });
});
