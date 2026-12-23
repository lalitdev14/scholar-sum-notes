import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { PLUS_MIGRATION_FILE } from "./missing-migration";
import {
  EMPTY_TUTOR_GLOBAL_SETTINGS,
  TUTOR_SETTING_BOUNDS,
  auditDiff,
  clampSetting,
  classSettingsFromRow,
  cleanBlockedTopics,
  globalSettingsFromRow,
  globalSettingsToRow,
  normalizeGlobalSettings,
  resolveTutorConfigFrom,
  truncateForAudit,
  type TutorGlobalSettings,
} from "./tutor-settings";

const settings = (patch: Partial<TutorGlobalSettings>): TutorGlobalSettings => ({
  ...EMPTY_TUTOR_GLOBAL_SETTINGS,
  ...patch,
});

const form = {
  enabled: true,
  globalInstructions: "",
  blockedTopics: [] as string[],
  strictness: "guided" as const,
  maxOutputTokens: { simple: null, standard: null, deep: null },
  dailyMessages: { free: null, pro: null, pro_plus: null },
  dailyTokens: { free: null, pro: null, pro_plus: null },
  globalDailyTokens: null,
  perMinute: null,
};

describe("clampSetting", () => {
  const b = TUTOR_SETTING_BOUNDS.maxOutputTokens;
  test("empty means default", () => {
    expect(clampSetting(null, b)).toBeNull();
    expect(clampSetting(undefined, b)).toBeNull();
    expect(clampSetting("", b)).toBeNull();
    expect(clampSetting("abc", b)).toBeNull();
  });
  test("clamps to 100–4,000 and rounds", () => {
    expect(clampSetting(5, b)).toBe(100);
    expect(clampSetting(99_999, b)).toBe(4000);
    expect(clampSetting("1,234", b)).toBe(1234);
    expect(clampSetting(450.6, b)).toBe(451);
    expect(clampSetting(-3, b)).toBe(100);
  });
});

describe("normalizeGlobalSettings", () => {
  test("clamps numbers and tidies topics", () => {
    const r = normalizeGlobalSettings({
      ...form,
      globalInstructions: "  Use US English.  ",
      blockedTopics: [" Politics ", "politics", "", "crypto   trading"],
      maxOutputTokens: { simple: 50, standard: "800", deep: 10_000 },
      dailyMessages: { free: 0, pro: 99_999 },
      dailyTokens: { free: 10, pro: "" },
      globalDailyTokens: 1e15,
      perMinute: 500,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.globalInstructions).toBe("Use US English.");
    expect(r.value.blockedTopics).toEqual(["Politics", "crypto trading"]);
    expect(r.value.maxOutputTokens).toEqual({ simple: 100, standard: 800, deep: 4000 });
    expect(r.value.dailyMessages).toEqual({ free: 1, pro: 10_000, pro_plus: null });
    expect(r.value.dailyTokens).toEqual({ free: 1000, pro: null, pro_plus: null });
    expect(r.value.globalDailyTokens).toBe(10_000_000_000);
    expect(r.value.perMinute).toBe(120);
  });
  test("more than 30 blocked topics is refused", () => {
    const topics = Array.from({ length: 31 }, (_, i) => `topic ${i}`);
    const r = normalizeGlobalSettings({ ...form, blockedTopics: topics });
    expect(r).toEqual({ ok: false, error: "Add at most 30 blocked topics." });
    expect(normalizeGlobalSettings({ ...form, blockedTopics: topics.slice(0, 30) }).ok).toBe(true);
  });
  test("cleanBlockedTopics drops duplicates case-insensitively", () => {
    expect(cleanBlockedTopics(["A", "a", " b  c ", ""])).toEqual(["A", "b c"]);
  });
});

describe("resolveTutorConfigFrom: setting > env > default", () => {
  test("defaults when nothing is set", () => {
    const r = resolveTutorConfigFrom({}, null);
    expect(r.migrated).toBe(false);
    expect(r.cost.enabled).toBe(true);
    expect(r.sources.enabled).toEqual({ value: true, source: "default" });
    expect(r.sources.maxOutputTokens.simple).toEqual({ value: 450, source: "default" });
    expect(r.sources.dailyMessages.free).toEqual({ value: 20, source: "default" });
    expect(r.sources.dailyTokens.pro).toEqual({ value: 300_000, source: "default" });
    expect(r.sources.globalDailyTokens).toEqual({ value: null, source: "default" });
    expect(r.sources.perMinute).toEqual({ value: 5, source: "default" });
    expect(r.strictness).toBe("guided");
  });

  test("env overrides the default", () => {
    const r = resolveTutorConfigFrom(
      {
        TUTOR_MAX_OUTPUT_TOKENS_DEEP: "900",
        TUTOR_DAILY_TOKENS_FREE: "1000",
        TUTOR_DAILY_MESSAGES_PRO: "150",
        TUTOR_GLOBAL_DAILY_TOKENS: "500000",
        TUTOR_PER_MINUTE: "3",
        TUTOR_DAILY_TOKENS_PRO: "nonsense",
      },
      null,
    );
    expect(r.sources.maxOutputTokens.deep).toEqual({ value: 900, source: "env" });
    expect(r.sources.dailyTokens.free).toEqual({ value: 1000, source: "env" });
    expect(r.sources.dailyMessages.pro).toEqual({ value: 150, source: "env" });
    expect(r.sources.globalDailyTokens).toEqual({ value: 500_000, source: "env" });
    expect(r.sources.perMinute).toEqual({ value: 3, source: "env" });
    // An invalid env value is ignored: the default applies.
    expect(r.sources.dailyTokens.pro).toEqual({ value: 300_000, source: "default" });
  });

  test("a setting overrides env; empty settings fall back", () => {
    const env = {
      TUTOR_MAX_OUTPUT_TOKENS_SIMPLE: "300",
      TUTOR_PER_MINUTE: "3",
      TUTOR_GLOBAL_DAILY_TOKENS: "9000",
    };
    const r = resolveTutorConfigFrom(
      env,
      settings({
        maxOutputTokens: { simple: 222, standard: null, deep: null },
        dailyMessages: { free: 7, pro: null, pro_plus: null },
        globalDailyTokens: 123_456,
      }),
    );
    expect(r.migrated).toBe(true);
    expect(r.sources.maxOutputTokens.simple).toEqual({ value: 222, source: "setting" });
    expect(r.sources.maxOutputTokens.standard).toEqual({ value: 800, source: "default" });
    expect(r.sources.perMinute).toEqual({ value: 3, source: "env" });
    expect(r.sources.dailyMessages.free).toEqual({ value: 7, source: "setting" });
    expect(r.sources.globalDailyTokens).toEqual({ value: 123_456, source: "setting" });
    expect(r.cost.maxOutputTokens.simple).toBe(222);
    expect(r.cost.dailyMessages).toEqual({ free: 7, pro: 200, pro_plus: 600 });
    expect(r.cost.globalDailyTokens).toBe(123_456);
  });

  test("Pro Plus: setting, then env, then default, and never less than Pro", () => {
    const env = {
      TUTOR_DAILY_MESSAGES_PRO_PLUS: "700",
      TUTOR_DAILY_TOKENS_PRO_PLUS: "nonsense",
    };
    const fromEnv = resolveTutorConfigFrom(env, null);
    expect(fromEnv.sources.dailyMessages.pro_plus).toEqual({ value: 700, source: "env" });
    expect(fromEnv.sources.dailyTokens.pro_plus).toEqual({ value: 900_000, source: "default" });
    const set = resolveTutorConfigFrom(
      env,
      settings({ dailyMessages: { free: null, pro: 300, pro_plus: 450 } }),
    );
    expect(set.sources.dailyMessages.pro_plus).toEqual({ value: 450, source: "setting" });
    // Only the Pro limit was raised, for example by an app version without Pro Plus.
    const raised = resolveTutorConfigFrom(
      {},
      settings({ dailyMessages: { free: null, pro: 1000, pro_plus: null } }),
    );
    expect(raised.cost.dailyMessages).toEqual({ free: 20, pro: 1000, pro_plus: 1000 });
  });

  test("global off from settings; the env kill switch always wins", () => {
    const off = resolveTutorConfigFrom({}, settings({ enabled: false }));
    expect(off.cost.enabled).toBe(false);
    expect(off.sources.enabled.source).toBe("setting");
    const envOff = resolveTutorConfigFrom({ TUTOR_ENABLED: "false" }, settings({ enabled: true }));
    expect(envOff.cost.enabled).toBe(false);
    expect(envOff.envDisabled).toBe(true);
    expect(envOff.sources.enabled).toEqual({ value: false, source: "env" });
  });

  test("prompt settings pass through", () => {
    const r = resolveTutorConfigFrom(
      {},
      settings({
        globalInstructions: "Be brief.",
        blockedTopics: ["politics"],
        strictness: "hints",
      }),
    );
    expect(r.globalInstructions).toBe("Be brief.");
    expect(r.blockedTopics).toEqual(["politics"]);
    expect(r.strictness).toBe("hints");
  });
});

describe("rows", () => {
  test("round trip and defensive clamping of hand-edited rows", () => {
    const s = settings({
      maxOutputTokens: { simple: 300, standard: null, deep: 4000 },
      perMinute: 9,
    });
    const back = globalSettingsFromRow({
      ...globalSettingsToRow(s),
      updated_at: "t",
      updated_by: null,
    });
    expect(back.maxOutputTokens).toEqual(s.maxOutputTokens);
    expect(back.perMinute).toBe(9);
    const odd = globalSettingsFromRow({
      ...globalSettingsToRow(s),
      max_output_tokens_simple: 1,
      strictness: "anything",
      per_minute: 100_000,
    });
    expect(odd.maxOutputTokens.simple).toBe(100);
    expect(odd.strictness).toBe("guided");
    expect(odd.perMinute).toBe(120);
  });
  test("the Pro Plus columns are only written when they exist", () => {
    const s = settings({
      dailyMessages: { free: null, pro: null, pro_plus: 650 },
      dailyTokens: { free: null, pro: null, pro_plus: 800_000 },
    });
    expect(globalSettingsToRow(s)).toMatchObject({
      daily_messages_pro_plus: 650,
      daily_tokens_pro_plus: 800_000,
    });
    expect(globalSettingsFromRow(globalSettingsToRow(s))).toMatchObject(s);
    const before = globalSettingsToRow(s, false);
    expect(Object.keys(before).filter((k) => k.includes("plus"))).toEqual([]);
    expect(globalSettingsFromRow(before).dailyMessages.pro_plus).toBeNull();
  });
  test("the SQL file allows the same numbers", () => {
    const sql = readFileSync(PLUS_MIGRATION_FILE, "utf8");
    const { dailyMessages: m, dailyTokens: t } = TUTOR_SETTING_BOUNDS;
    expect(sql).toContain(`(daily_messages_pro_plus BETWEEN ${m.min} AND ${m.max})`);
    expect(sql).toContain(`(daily_tokens_pro_plus BETWEEN ${t.min} AND ${t.max})`);
  });
  test("class settings default to on with no text", () => {
    expect(classSettingsFromRow(null)).toEqual({
      enabled: true,
      subjectContext: "",
      extraRules: "",
    });
  });
});

describe("audit helpers", () => {
  test("only changed fields, long text truncated", () => {
    const long = "x".repeat(1000);
    const d = auditDiff({ a: 1, b: "same", t: "" }, { a: 2, b: "same", t: long });
    expect(Object.keys(d)).toEqual(["a", "t"]);
    expect(d["a"]).toEqual({ before: 1, after: 2 });
    expect(String(d["t"]!.after)).toContain("… (1000 chars)");
    expect(String(d["t"]!.after).length).toBeLessThan(330);
    expect(truncateForAudit({ x: [long] })).toEqual({ x: [`${"x".repeat(300)}… (1000 chars)`] });
  });
});
