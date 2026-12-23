import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import {
  isMissingTableError,
  migrationFileFor,
  missingObject,
  PLANS_MIGRATION_FILE,
  PLUS_MIGRATION_FILE,
  STUDY_MIGRATION_FILE,
  TRIAL_MIGRATION_FILE,
} from "./missing-migration";

const relation = (name: string) => ({
  code: "42P01",
  message: `relation "${name}" does not exist`,
});
const table = (name: string) => ({
  code: "PGRST205",
  message: `Could not find the table 'public.${name}' in the schema cache`,
});
const fn = (name: string) => ({
  code: "PGRST202",
  message: `Could not find the function public.${name}(_user_id) in the schema cache`,
});

describe("missing database objects", () => {
  it("reads the name out of every kind of message", () => {
    expect(missingObject(relation("public.user_plans"))).toBe("user_plans");
    expect(missingObject(table("study_cards"))).toBe("study_cards");
    expect(missingObject(fn("study_access"))).toBe("study_access");
    expect(
      missingObject({
        code: "42883",
        message: "function public.plan_info(uuid) does not exist",
      }),
    ).toBe("plan_info");
    expect(
      missingObject({
        code: "PGRST202",
        message:
          "Could not find the function public.my_plan without parameters in the schema cache",
      }),
    ).toBe("my_plan");
  });
  it("other errors are not about a missing object", () => {
    for (const error of [
      null,
      { code: "23505", message: "duplicate" },
      { code: "42703", message: 'column "cards" does not exist' },
      { message: "timeout" },
    ])
      expect([missingObject(error), migrationFileFor(error)]).toEqual([null, null]);
  });
  it("names the file that makes the object, whichever feature asked", () => {
    expect(migrationFileFor(relation("public.user_plans"))).toBe(PLANS_MIGRATION_FILE);
    expect(migrationFileFor(fn("study_access"))).toBe(STUDY_MIGRATION_FILE);
    expect(migrationFileFor(fn("study_reserve"))).toBe(TRIAL_MIGRATION_FILE);
    expect(migrationFileFor(table("pro_trial_settings"))).toBe(TRIAL_MIGRATION_FILE);
    expect(migrationFileFor(relation("classes"))).toBeNull();
  });
  it("only blames a table that is the missing one", () => {
    expect(isMissingTableError(table("study_cards"), "study_cards")).toBe(true);
    expect(isMissingTableError(relation("public.user_plans"), "study_cards")).toBe(false);
    expect(isMissingTableError({ code: "42P01", message: "" }, "tutor_settings")).toBe(true);
    expect(isMissingTableError(null, "study_cards")).toBe(false);
  });
  it("the files exist and the newest one asks for the other two by name", () => {
    for (const file of [PLANS_MIGRATION_FILE, STUDY_MIGRATION_FILE, TRIAL_MIGRATION_FILE])
      expect(existsSync(file)).toBe(true);
    const sql = readFileSync(TRIAL_MIGRATION_FILE, "utf8");
    expect(sql).toContain(`Run ${PLANS_MIGRATION_FILE} first`);
    expect(sql).toContain(`Run ${STUDY_MIGRATION_FILE} first`);
    expect(sql).not.toMatch(/ON auth\.users/);
    const names = readdirSync("supabase/migrations").sort();
    expect(names.indexOf(TRIAL_MIGRATION_FILE.split("/").pop()!)).toBeGreaterThan(
      names.indexOf("20261223130000_note_versions.sql"),
    );
  });
  it("the Pro Plus file comes after the files it needs, and asks for them by name", () => {
    const sql = readFileSync(PLUS_MIGRATION_FILE, "utf8");
    for (const file of [
      PLANS_MIGRATION_FILE,
      "supabase/migrations/20261222190000_tutor_settings.sql",
      STUDY_MIGRATION_FILE,
      TRIAL_MIGRATION_FILE,
    ]) {
      expect(sql).toContain(`Run ${file} first`);
      expect(PLUS_MIGRATION_FILE > file).toBe(true);
    }
  });
});
