import { describe, expect, test } from "bun:test";
import { carryEdits, conflictLabel, resolveNoteSync, withConflictCopy } from "./conflict";

const fmt = (ms: number) => new Date(ms).toISOString();
const T0 = "2026-12-01T09:00:00.000Z";
const device = (
  content: string,
  editedAt: number,
  base: string | null = T0,
  baseContent: string | null = "<p>base</p>",
) => ({
  content,
  baseUpdatedAt: base,
  baseContent,
  editedAt,
});

describe("note conflict resolution", () => {
  test("no server note yet: create it", () => {
    expect(resolveNoteSync(device("<p>new</p>", 1), null, fmt)).toEqual({
      action: "insert",
      content: "<p>new</p>",
      conflict: null,
    });
  });

  test("server unchanged since the device copy was based on it: plain update", () => {
    const r = resolveNoteSync(
      device("<p>mine</p>", 5),
      { content: "<p>base</p>", updated_at: T0 },
      fmt,
    );
    expect(r).toEqual({ action: "update", content: "<p>mine</p>", conflict: null });
  });

  test("only updated_at moved (e.g. a new summary) but text is the base: plain update", () => {
    const r = resolveNoteSync(
      device("<p>mine</p>", 5),
      { content: "<p>base</p>", updated_at: "2026-12-01T10:00:00.000Z" },
      fmt,
    );
    expect(r.action).toBe("update");
    expect(r.conflict).toBeNull();
  });

  test("same text on both sides: nothing to write", () => {
    const r = resolveNoteSync(
      device("<p>x</p>", 5),
      { content: "<p>x</p>", updated_at: "other" },
      fmt,
    );
    expect(r.action).toBe("none");
  });

  test("edited elsewhere, device copy newer: device wins, server copy kept as conflict copy", () => {
    const serverAt = Date.parse("2026-12-01T10:00:00.000Z");
    const r = resolveNoteSync(
      device("<p>device</p>", serverAt + 60_000),
      { content: "<p>laptop</p>", updated_at: "2026-12-01T10:00:00.000Z" },
      fmt,
    );
    expect(r.conflict).toBe("device-wins");
    expect(r.content).toBe(
      withConflictCopy("<p>device</p>", "<p>laptop</p>", conflictLabel("server", serverAt, fmt)),
    );
    expect(r.content).toContain("Conflict copy (server, 2026-12-01T10:00:00.000Z)");
  });

  test("edited elsewhere later than the device: server wins, device copy kept", () => {
    const serverAt = Date.parse("2026-12-01T10:00:00.000Z");
    const r = resolveNoteSync(
      device("<p>device</p>", serverAt - 60_000),
      { content: "<p>laptop</p>", updated_at: "2026-12-01T10:00:00.000Z" },
      fmt,
    );
    expect(r.conflict).toBe("server-wins");
    expect(r.content.startsWith("<p>laptop</p>")).toBe(true);
    expect(r.content).toContain(`Conflict copy (device, ${fmt(serverAt - 60_000)})`);
    expect(r.content).toContain("<p>device</p>");
  });

  test("no text is lost in either direction", () => {
    for (const editedAt of [0, Date.parse(T0) + 1e9]) {
      const r = resolveNoteSync(
        device("<p>A text</p>", editedAt),
        { content: "<p>B text</p>", updated_at: "2026-12-01T11:00:00.000Z" },
        fmt,
      );
      expect(r.content).toContain("<p>A text</p>");
      expect(r.content).toContain("<p>B text</p>");
    }
  });

  test("retrying after a lost answer does not add a second conflict copy", () => {
    const first = resolveNoteSync(
      device("<p>device</p>", Date.parse(T0) + 1e9),
      { content: "<p>laptop</p>", updated_at: "2026-12-01T10:00:00.000Z" },
      fmt,
    );
    const again = resolveNoteSync(
      device("<p>device</p>", Date.parse(T0) + 1e9),
      { content: first.content, updated_at: "2026-12-01T12:00:00.000Z" },
      fmt,
    );
    expect(again.action).toBe("none");
  });

  test("device extended the server text: update without a conflict copy", () => {
    const r = resolveNoteSync(
      device("<p>laptop</p><p>more from class</p>", 5, null, null),
      { content: "<p>laptop</p>", updated_at: "x" },
      fmt,
    );
    expect(r).toEqual({
      action: "update",
      content: "<p>laptop</p><p>more from class</p>",
      conflict: null,
    });
  });

  test("never saw a server note but one exists with other text: conflict, both kept", () => {
    const r = resolveNoteSync(
      device("<p>phone</p>", 5, null, null),
      { content: "<p>laptop</p>", updated_at: "2026-12-01T10:00:00.000Z" },
      fmt,
    );
    expect(r.conflict).toBe("server-wins");
    expect(r.content).toContain("<p>phone</p>");
  });

  test("the conflict heading is escaped", () => {
    expect(withConflictCopy("a", "b", "<x>")).toBe("a<hr><p><strong>&lt;x&gt;</strong></p>b");
  });
});

describe("a save whose answer was lost", () => {
  const later = "2026-12-01T10:00:00.000Z";
  const sent = (content: string, ...texts: string[]) => ({
    ...device(content, Date.parse(later) + 1),
    sent: texts,
  });

  test("the server has this device's earlier text: plain update, no conflict copy", () => {
    const r = resolveNoteSync(
      sent("<p>v2</p>", "<p>v1</p>"),
      { content: "<p>v1</p>", updated_at: later },
      fmt,
    );
    expect(r).toEqual({ action: "update", content: "<p>v2</p>", conflict: null });
  });

  test("the server merged the earlier text with another device's: the other text stays", () => {
    const label = conflictLabel("server", 5, fmt);
    const merged = withConflictCopy("<p>v1</p>", "<p>phone</p>", label);
    const r = resolveNoteSync(
      sent("<p>v2</p>", "<p>v1</p>"),
      { content: merged, updated_at: later },
      fmt,
    );
    expect(r.content).toBe(withConflictCopy("<p>v2</p>", "<p>phone</p>", label));
  });

  test("carryEdits only accepts a merge of that text", () => {
    expect(carryEdits("<p>v1</p><p>more</p>", "<p>v1</p>", "<p>v2</p>")).toBeNull();
    expect(carryEdits("<p>a</p>", "", "<p>v2</p>")).toBeNull();
    const both = withConflictCopy("<p>phone</p>", "<p>v1</p>", conflictLabel("device", 5, fmt));
    expect(carryEdits(both, "<p>v1</p>", "<p>v2</p>")).toBe(both.replace("v1", "v2"));
  });
});
