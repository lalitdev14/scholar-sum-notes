import { describe, expect, test } from "bun:test";
import { resolveNoteSync } from "./conflict";

const T0 = "2026-12-01T09:00:00.000Z";
const device = (
  content: string,
  base: string | null = T0,
  baseContent: string | null = "<p>base</p>",
) => ({
  content,
  baseUpdatedAt: base,
  baseContent,
});

describe("note conflict resolution", () => {
  test("no server note yet: create it", () => {
    expect(resolveNoteSync(device("<p>new</p>"), null)).toEqual({
      action: "insert",
      content: "<p>new</p>",
    });
  });

  test("server unchanged since the device copy was based on it: plain update", () => {
    const r = resolveNoteSync(device("<p>mine</p>"), { content: "<p>base</p>", updated_at: T0 });
    expect(r).toEqual({ action: "update", content: "<p>mine</p>" });
  });

  test("only updated_at moved (e.g. a new summary) but text is the base: plain update", () => {
    const r = resolveNoteSync(device("<p>mine</p>"), {
      content: "<p>base</p>",
      updated_at: "2026-12-01T10:00:00.000Z",
    });
    expect(r.action).toBe("update");
  });

  test("same text on both sides: nothing to write", () => {
    const r = resolveNoteSync(device("<p>x</p>"), { content: "<p>x</p>", updated_at: "other" });
    expect(r.action).toBe("none");
  });

  const later = "2026-12-01T10:00:00.000Z";
  const base = "<p>base</p>";

  test("changed in different places: combined, whichever is newer", () => {
    const r = resolveNoteSync(device(base + "<p>device</p>"), {
      content: "<p>laptop</p>" + base,
      updated_at: later,
    });
    expect(r).toEqual({ action: "update", content: "<p>laptop</p>" + base + "<p>device</p>" });
  });

  test("the same passage changed: both versions stay, without any heading", () => {
    const r = resolveNoteSync(device("<p>device text</p>"), {
      content: "<p>laptop words</p>",
      updated_at: later,
    });
    expect(r.content).toBe("<p>device text</p><p>laptop words</p>");
  });

  test("deleted offline: stays deleted, the other device's new text is kept", () => {
    const r = resolveNoteSync(device("<p>a</p>", T0, "<p>a</p><p>b</p>"), {
      content: "<p>a</p><p>b</p><p>new</p>",
      updated_at: later,
    });
    expect(r).toEqual({ action: "update", content: "<p>a</p><p>new</p>" });
  });

  test("retrying after a lost answer adds nothing twice", () => {
    const mine = device("<p>device text</p>");
    const first = resolveNoteSync(mine, { content: "<p>laptop words</p>", updated_at: later });
    const again = resolveNoteSync(
      { ...mine, sent: [mine.content] },
      { content: first.content, updated_at: "2026-12-01T12:00:00.000Z" },
    );
    expect(again.action).toBe("none");
  });

  test("never saw a server note: the same blocks once, the rest of both", () => {
    expect(
      resolveNoteSync(device("<p>laptop</p><p>more from class</p>", null, null), {
        content: "<p>laptop</p>",
        updated_at: "x",
      }),
    ).toEqual({ action: "update", content: "<p>laptop</p><p>more from class</p>" });
    const r = resolveNoteSync(device("<p>phone</p>", null, null), {
      content: "<p>laptop</p>",
      updated_at: later,
    });
    expect(r.content).toBe("<p>laptop</p><p>phone</p>");
  });
});

describe("a save whose answer was lost", () => {
  const later = "2026-12-01T10:00:00.000Z";
  const sent = (content: string, ...texts: string[]) => ({ ...device(content), sent: texts });

  test("the server has this device's earlier text: plain update", () => {
    const r = resolveNoteSync(sent("<p>v2</p>", "<p>v1</p>"), {
      content: "<p>v1</p>",
      updated_at: later,
    });
    expect(r).toEqual({ action: "update", content: "<p>v2</p>" });
  });

  test("the server merged the earlier text with another device's: the other text stays", () => {
    const r = resolveNoteSync(sent("<p>v2</p>", "<p>v1</p>"), {
      content: "<p>v1</p><p>phone</p>",
      updated_at: later,
    });
    expect(r.content).toBe("<p>v2</p><p>phone</p>");
  });
});
