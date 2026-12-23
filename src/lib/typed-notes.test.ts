import { describe, expect, test } from "bun:test";
import { withConflictCopy } from "@/lib/offline/conflict";
import {
  AUTOSAVE_IDLE_MS,
  AUTOSAVE_MAX_MS,
  DEVICE_SAVE_MS,
  autosaveDelay,
  decideServerCopy,
  isOlder,
  type ServerCopy,
} from "./typed-notes";

const T = (s: number) => new Date(Date.UTC(2026, 11, 23, 10, 0, s)).toISOString();
const copy = (content: string, s = 0, id = "n1"): ServerCopy => ({ id, content, updatedAt: T(s) });
const base = copy("<p>base</p>");

describe("isOlder", () => {
  test("compares times, also in different formats", () => {
    expect(isOlder("2026-12-23T10:00:00+00:00", "2026-12-23T10:00:01.5+00:00")).toBe(true);
    expect(isOlder("2026-12-23T12:00:00+02:00", "2026-12-23T10:00:01Z")).toBe(true);
    expect(isOlder(T(1), T(1))).toBe(false);
  });
  test("sees microseconds, which Date drops", () => {
    expect(isOlder("2026-12-23T10:00:00.123456+00:00", "2026-12-23T10:00:00.1237+00:00")).toBe(
      true,
    );
    expect(isOlder("2026-12-23T10:00:00.1237+00:00", "2026-12-23T10:00:00.123456+00:00")).toBe(
      false,
    );
  });
});

describe("decideServerCopy", () => {
  test("first load shows the note", () => {
    expect(decideServerCopy({ text: "", base: null, sent: [] }, base)).toEqual({
      action: "show",
      text: "<p>base</p>",
    });
  });
  test("no unsaved edits: a newer copy from another device is shown (AC-2)", () => {
    expect(
      decideServerCopy({ text: base.content, base, sent: [] }, copy("<p>phone</p>", 5)),
    ).toEqual({ action: "show", text: "<p>phone</p>" });
  });
  test("only the summary changed: the typed text stays (AC-1)", () => {
    expect(
      decideServerCopy({ text: "<p>typed</p>", base, sent: [] }, copy(base.content, 5)).action,
    ).toBe("rebase");
  });
  test("our own save arrives while more was typed: the typed text stays (AC-1)", () => {
    const state = { text: "<p>v2</p>", base, sent: ["<p>v1</p>"] };
    expect(decideServerCopy(state, copy("<p>v1</p>", 5)).action).toBe("rebase");
  });
  test("an answer from before our copy is ignored, also without unsaved edits", () => {
    const newer = copy("<p>saved</p>", 9);
    expect(
      decideServerCopy({ text: newer.content, base: newer, sent: [] }, copy("<p>old</p>", 3))
        .action,
    ).toBe("ignore");
  });
  test("a note created again after a delete isn't mistaken for an old answer", () => {
    const old = copy("<p>a</p>", 9);
    expect(
      decideServerCopy({ text: old.content, base: old, sent: [] }, copy("<p>b</p>", 3, "n2"))
        .action,
    ).toBe("show");
  });
  test("unsaved edits and a different copy: the student chooses (AC-3)", () => {
    expect(
      decideServerCopy({ text: "<p>mine</p>", base, sent: [] }, copy("<p>phone</p>", 5)).action,
    ).toBe("offer");
  });
  test("typed before the note finished loading: not replaced", () => {
    expect(decideServerCopy({ text: "<p>early</p>", base: null, sent: [] }, base).action).toBe(
      "offer",
    );
  });
  test("cleared editor and a different copy: not refilled", () => {
    expect(decideServerCopy({ text: "", base, sent: [] }, copy("<p>phone</p>", 5)).action).toBe(
      "offer",
    );
  });
  test("a merge made from our text is shown with what was typed since", () => {
    const mineFirst = withConflictCopy("<p>v1</p>", "<p>phone</p>", "Conflict copy (server, x)");
    const theirsFirst = withConflictCopy("<p>phone</p>", "<p>v1</p>", "Conflict copy (device, x)");
    const state = { text: "<p>v2</p>", base, sent: ["<p>v1</p>"] };
    expect(decideServerCopy(state, copy(mineFirst, 5))).toEqual({
      action: "show",
      text: mineFirst.replace("<p>v1</p>", "<p>v2</p>"),
    });
    expect(decideServerCopy(state, copy(theirsFirst, 5))).toEqual({
      action: "show",
      text: theirsFirst.replace("<p>v1</p>", "<p>v2</p>"),
    });
  });
});

describe("autosaveDelay (AC-4)", () => {
  const s = { now: 1000, lastEditAt: 1000, firstUnsavedAt: 1000, toDevice: false, failures: 0 };
  test("3 seconds after the last edit", () => {
    expect(autosaveDelay(s)).toBe(AUTOSAVE_IDLE_MS);
    expect(autosaveDelay({ ...s, now: 2500 })).toBe(AUTOSAVE_IDLE_MS - 1500);
  });
  test("at the latest 30 seconds after the first unsaved edit", () => {
    const now = 1000 + AUTOSAVE_MAX_MS - 500;
    expect(autosaveDelay({ ...s, now, lastEditAt: now })).toBe(500);
    expect(autosaveDelay({ ...s, now: now + 5000, lastEditAt: now + 5000 })).toBe(0);
  });
  test("much sooner on the device", () => {
    expect(autosaveDelay({ ...s, toDevice: true })).toBe(DEVICE_SAVE_MS);
  });
  test("failed saves wait longer each time, up to a minute", () => {
    const waits = [1, 2, 3, 20].map((failures) => autosaveDelay({ ...s, failures }));
    expect(waits).toEqual([6000, 12000, 24000, 60000]);
  });
});
