import { describe, expect, test } from "bun:test";
import {
  BACKOFF_BASE_MS,
  BACKOFF_MAX_MS,
  backoffMs,
  dueOps,
  enqueueOp,
  isAlreadyExists,
  isNetworkError,
  markFailed,
  rebaseAfter,
  sortOps,
} from "./outbox";
import type { NewOp, Op } from "./types";

const note = (classId: string, content: string, editedAt = 1): NewOp => ({
  kind: "note",
  key: `note:${classId}`,
  group: `class:${classId}`,
  payload: {
    classId,
    noteId: null,
    newNoteId: `new-${content}`,
    content,
    baseUpdatedAt: "2026-12-01T00:00:00Z",
    baseContent: "base",
    editedAt,
  },
});

function add(ops: Op[], next: NewOp, now: number, inflightId: string | null = null) {
  return enqueueOp(ops, next, { now, id: `op${now}`, seq: now, inflightId }).ops;
}

describe("outbox ordering and coalescing", () => {
  test("ops run oldest first, seq breaks ties", () => {
    const ops = [
      { createdAt: 5, seq: 2 },
      { createdAt: 1, seq: 9 },
      { createdAt: 5, seq: 1 },
    ];
    expect(sortOps(ops)).toEqual([
      { createdAt: 1, seq: 9 },
      { createdAt: 5, seq: 1 },
      { createdAt: 5, seq: 2 },
    ]);
  });

  test("repeated edits of one note become one op that keeps its place and first base", () => {
    let ops: Op[] = [];
    ops = add(ops, note("A", "v1", 10), 10);
    ops = add(
      ops,
      { kind: "summary", key: "summary:A", group: "class:A", payload: { classId: "A" } },
      11,
    );
    const second = note("A", "v2", 12);
    (second.payload as { baseUpdatedAt: string }).baseUpdatedAt = "later";
    ops = add(ops, second, 12);
    expect(ops).toHaveLength(2);
    const [first, summary] = sortOps(ops);
    expect(first!.kind).toBe("note");
    expect(summary!.kind).toBe("summary");
    const p = (first as Op<"note">).payload;
    expect(p.content).toBe("v2");
    expect(p.editedAt).toBe(12);
    expect(p.baseUpdatedAt).toBe("2026-12-01T00:00:00Z");
    expect(first!.createdAt).toBe(10);
  });

  test("an op being sent is never changed: the newer edit queues after it", () => {
    let ops: Op[] = add([], note("A", "v1"), 1);
    ops = add(ops, note("A", "v2"), 2, "op1");
    expect(ops.map((o) => (o as Op<"note">).payload.content)).toEqual(["v1", "v2"]);
  });

  test("a merged op is retried at once (attempts reset)", () => {
    let ops: Op[] = add([], note("A", "v1"), 1);
    ops = [markFailed(ops[0]!, new Error("x"), 100, () => 0.5)];
    expect(ops[0]!.attempts).toBe(1);
    ops = add(ops, note("A", "v2"), 200);
    expect(ops[0]!.attempts).toBe(0);
    expect(ops[0]!.nextAttemptAt).toBe(0);
  });

  test("a second summary request for a class is not queued twice", () => {
    const s: NewOp = {
      kind: "summary",
      key: "summary:A",
      group: "class:A",
      payload: { classId: "A" },
    };
    expect(add(add([], s, 1), s, 2)).toHaveLength(1);
  });

  test("a group waiting to retry holds back its later ops; other groups still run", () => {
    let ops: Op[] = [];
    ops = add(ops, note("A", "a"), 1);
    ops = add(
      ops,
      { kind: "summary", key: "summary:A", group: "class:A", payload: { classId: "A" } },
      2,
    );
    ops = add(ops, note("B", "b"), 3);
    ops = ops.map((o) => (o.key === "note:A" ? { ...o, nextAttemptAt: 1000 } : o));
    expect(dueOps(ops, 500).map((o) => o.key)).toEqual(["note:B"]);
    expect(dueOps(ops, 1000).map((o) => o.key)).toEqual(["note:A", "summary:A", "note:B"]);
  });

  test("after a note is sent, later edits start from the new server copy", () => {
    let ops: Op[] = add([], note("A", "v1"), 1);
    ops = add(ops, note("A", "v2"), 2, "op1");
    const rebased = rebaseAfter(ops, ops[0]!, {
      note: { id: "n1", content: "v1", updatedAt: "T2" },
    });
    const p = (rebased[1] as Op<"note">).payload;
    expect(p).toMatchObject({ noteId: "n1", baseUpdatedAt: "T2", baseContent: "v1" });
  });
});

describe("an op merged with another device's text", () => {
  test("a newer edit behind it keeps its base, so the other text isn't overwritten", () => {
    let ops = add([], note("A", "v1"), 1);
    ops = add(ops, note("A", "v2"), 2, "op1");
    const [, later] = rebaseAfter(ops, ops[0]!, {
      note: { id: "n1", content: "v1 + phone", updatedAt: "T2" },
      conflict: true,
    });
    expect((later as Op<"note">).payload).toMatchObject({
      noteId: "n1",
      baseUpdatedAt: "2026-12-01T00:00:00Z",
      baseContent: "base",
      sent: ["v1"],
    });
  });
});

describe("retry backoff", () => {
  test("doubles each attempt within ±20 % and is capped", () => {
    expect(backoffMs(1, () => 0.5)).toBe(BACKOFF_BASE_MS);
    expect(backoffMs(2, () => 0.5)).toBe(BACKOFF_BASE_MS * 2);
    expect(backoffMs(3, () => 0.5)).toBe(BACKOFF_BASE_MS * 4);
    expect(backoffMs(2, () => 0)).toBe(BACKOFF_BASE_MS * 2 * 0.8);
    expect(backoffMs(2, () => 1)).toBe(BACKOFF_BASE_MS * 2 * 1.2);
    expect(backoffMs(50, () => 1)).toBe(BACKOFF_MAX_MS);
  });

  test("markFailed counts the attempt, schedules the retry and keeps the error", () => {
    const [op] = add([], note("A", "v"), 1);
    const failed = markFailed(op!, new Error("Failed to fetch"), 1000, () => 0.5);
    expect(failed.attempts).toBe(1);
    expect(failed.nextAttemptAt).toBe(1000 + BACKOFF_BASE_MS);
    expect(failed.lastError).toBe("Failed to fetch");
  });
});

describe("error classification", () => {
  test("no-connection errors from fetch and supabase-js", () => {
    expect(isNetworkError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkError(new TypeError("Load failed"))).toBe(true);
    expect(isNetworkError(new TypeError("NetworkError when attempting to fetch resource."))).toBe(
      true,
    );
    expect(isNetworkError({ message: "TypeError: Failed to fetch", code: "" })).toBe(true);
    expect(
      isNetworkError({
        name: "StorageUnknownError",
        originalError: new TypeError("Failed to fetch"),
      }),
    ).toBe(true);
    expect(isNetworkError({ code: "42501", message: "permission denied" })).toBe(false);
    expect(isNetworkError(null)).toBe(false);
  });

  test("already-exists answers count as done", () => {
    expect(isAlreadyExists({ code: "23505" })).toBe(true);
    expect(isAlreadyExists({ statusCode: "409", message: "The resource already exists" })).toBe(
      true,
    );
    expect(isAlreadyExists({ code: "42501" })).toBe(false);
  });
});
