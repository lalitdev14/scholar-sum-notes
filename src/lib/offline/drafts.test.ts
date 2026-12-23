import { describe, expect, test } from "bun:test";
import { enqueueOp } from "./outbox";
import type { NotePayload, Op } from "./types";

const note = (content: string, editedAt: number, sent: string[] = []): NotePayload => ({
  classId: "A",
  noteId: null,
  newNoteId: "new",
  content,
  baseUpdatedAt: "T",
  baseContent: "<p>base</p>",
  editedAt,
  sent,
});
const add = (ops: Op[], payload: NotePayload) =>
  enqueueOp(
    ops,
    { kind: "note", key: "note:A", group: "class:A", payload },
    {
      now: 1,
      id: `op${ops.length}`,
      seq: ops.length,
    },
  ).ops;
/** The text that is sent when `next` is queued while `waiting` is there. */
function queued(waiting: NotePayload | null, next: NotePayload) {
  const ops = add(waiting ? add([], waiting) : [], next);
  expect(ops).toHaveLength(1);
  return (ops[0] as Op<"note">).payload.content;
}

describe("a closed tab's draft, or another tab's text, joins the offline queue", () => {
  test("nothing waiting: queued as it is", () => {
    expect(queued(null, note("<p>a</p>", 1))).toBe("<p>a</p>");
  });
  test("already queued: nothing is added twice", () => {
    expect(queued(note("<p>a</p><p>b</p>", 1), note("<p>a</p>", 2))).toBe("<p>a</p><p>b</p>");
  });
  test("typed on top of the queued text: replaces it", () => {
    expect(queued(note("<p>a</p>", 1), note("<p>changed</p>", 2, ["<p>a</p>"]))).toBe(
      "<p>changed</p>",
    );
  });
  test("two tabs with different text: both kept, without any heading", () => {
    const [one, two] = [note("<p>tab one</p>", 1), note("<p>second words</p>", 2)];
    expect(queued(one, two)).toBe("<p>second words</p><p>tab one</p>");
    expect(queued(two, one)).toBe("<p>second words</p><p>tab one</p>");
  });
  test("two tabs typing offline in turn: each keeps its own and the other's text", () => {
    const base = "<p>base</p>";
    let ops = add([], note(`${base}<p>one</p>`, 1));
    ops = add(ops, note(`<p>two</p>${base}`, 2));
    ops = add(ops, note(`${base}<p>one more</p>`, 3, [`${base}<p>one</p>`]));
    expect((ops[0] as Op<"note">).payload.content).toBe(`<p>two</p>${base}<p>one more</p>`);
  });
});
