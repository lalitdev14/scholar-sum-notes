import { describe, expect, test } from "bun:test";
import { mergeDraft, type NoteDraft } from "./drafts";

const draft = (content: string, editedAt: number, sent: string[] = []): NoteDraft => ({
  classId: "A",
  noteId: null,
  content,
  baseUpdatedAt: "T",
  baseContent: "<p>base</p>",
  editedAt,
  sent,
});
const waiting = (content: string, editedAt: number) => ({ content, editedAt });

describe("a closed tab's draft joins the offline queue", () => {
  test("nothing waiting: queued as it is", () => {
    const d = draft("<p>a</p>", 1);
    expect(mergeDraft(null, d)).toBe(d);
  });
  test("already queued: nothing to do", () => {
    expect(mergeDraft(waiting("<p>a</p><p>b</p>", 1), draft("<p>a</p>", 2))).toBeNull();
  });
  test("typed on top of the queued text: replaces it", () => {
    const d = draft("<p>changed</p>", 2, ["<p>a</p>"]);
    expect(mergeDraft(waiting("<p>a</p>", 1), d)).toBe(d);
  });
  test("two tabs with different text: both kept, the newer one first", () => {
    const one = mergeDraft(waiting("<p>tab 1</p>", 1), draft("<p>tab 2</p>", 2))!;
    expect(one.content).toMatch(/^<p>tab 2<\/p>.*Conflict copy.*<p>tab 1<\/p>$/);
    const two = mergeDraft(waiting("<p>tab 1</p>", 3), draft("<p>tab 2</p>", 2))!;
    expect(two.content).toMatch(/^<p>tab 1<\/p>.*Conflict copy.*<p>tab 2<\/p>$/);
    expect(two.editedAt).toBe(3);
  });
});
