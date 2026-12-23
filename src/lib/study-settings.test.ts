import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { friendlyError } from "@/lib/utils";
import {
  DEFAULT_STUDY_SETTINGS,
  STUDY_BOUNDS,
  STUDY_MIGRATION_FILE,
  STUDY_OFF,
  STUDY_RESTING,
  StudySettingsInput,
  normalizeStudySettings,
  studyAccessFrom,
  studySettingsFromRow,
  studySettingsToRow,
  studyView,
  type StudyAccess,
} from "./study-settings";
import { loadStudyAccess, withStudyCharge } from "./study-settings.server";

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
      daily: { free: 3, pro: 10 },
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
    expect(form({ daily: { free: 0, pro: "5000" }, siteDaily: 1e9 })).toMatchObject({
      daily: { free: 1, pro: 100 },
      siteDaily: 10_000,
    });
  });
  it("survives a round trip through the database row", () => {
    const s = form({ daily: { free: 1, pro: 7 }, siteDaily: 55, siteUnlimited: true });
    expect(studySettingsFromRow(studySettingsToRow(s))).toEqual(s);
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
      `(daily_free BETWEEN ${b.daily.min} AND ${b.daily.max})`,
      `(daily_pro BETWEEN ${b.daily.min} AND ${b.daily.max})`,
      `(site_daily BETWEEN ${b.siteDaily.min} AND ${b.siteDaily.max})`,
      `'${STUDY_OFF.replace("'", "''")}'`,
    ])
      expect(sql).toContain(part);
    expect(sql).not.toContain("FUNCTION public.consume_ai_quota");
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
    expect(studyAccessFrom(true, row(true, false))).toEqual({ state: "on", dailyLimit: 3 });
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

  const on: StudyAccess = { state: "on", dailyLimit: 3 };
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

describe("counting a generation", () => {
  const ok = { study_charge: { result: "ok", day: "2026-12-23" }, study_refund: true };
  it("counts first, and keeps the count when it worked", async () => {
    const { calls, db } = fakeDb(ok);
    expect(await withStudyCharge("u", async () => calls.length, db)).toBe(1);
    expect(calls.map((c) => c[0])).toEqual(["study_charge"]);
  });
  it("gives a failed try back once, for the day it was counted, and passes the error on", async () => {
    const { calls, db } = fakeDb(ok);
    const fail = async () => {
      throw new Error("no cards");
    };
    await expect(withStudyCharge("u", fail, db)).rejects.toThrow("no cards");
    expect(calls.slice(1)).toEqual([["study_refund", { _user_id: "u", _day: "2026-12-23" }]]);
  });
  it("never runs the AI, and gives nothing back, unless the database said ok", async () => {
    for (const [answer, text] of [
      [{ result: "off" }, STUDY_OFF],
      [{ result: "user_limit" }, "today's limit"],
      [{ result: "site_limit" }, "Study mode is resting for today"],
      [null, STUDY_OFF],
      [{ result: "ok" }, STUDY_OFF],
      [new Error("boom"), "Could not check your AI usage"],
    ] as const) {
      const { calls, db } = fakeDb({ study_charge: answer });
      let ran = false;
      const run = async () => void (ran = true);
      await expect(withStudyCharge("u", run, db)).rejects.toThrow(text);
      expect([ran, calls.length]).toEqual([false, 1]);
    }
  });
});

describe("loading access", () => {
  const before = process.env["STUDY_ENABLED"];
  afterEach(() => {
    if (before === undefined) delete process.env["STUDY_ENABLED"];
    else process.env["STUDY_ENABLED"] = before;
  });
  const missing = Object.assign(
    new Error("Could not find the function public.study_access(_user_id) in the schema cache"),
    { code: "PGRST202" },
  );
  it("STUDY_ENABLED=false: off without asking the database", async () => {
    process.env["STUDY_ENABLED"] = "false";
    const { calls, db } = fakeDb({ study_access: { enabled: true, admin: true, daily_limit: 9 } });
    expect((await loadStudyAccess("u", db)).state).toBe("off");
    expect(calls).toEqual([]);
  });
  it("the SQL file hasn't run: off for students, 'setup' for admins", async () => {
    delete process.env["STUDY_ENABLED"];
    expect((await loadStudyAccess("u", fakeDb({ study_access: missing }).db)).state).toBe("off");
    const admin = fakeDb({ study_access: missing, roles: [{ role: "admin" }] });
    expect((await loadStudyAccess("u", admin.db)).state).toBe("setup");
  });
  it("another database error is not mistaken for on", async () => {
    delete process.env["STUDY_ENABLED"];
    const { db } = fakeDb({ study_access: new Error("timeout") });
    await expect(loadStudyAccess("u", db)).rejects.toThrow("timeout");
  });
});
