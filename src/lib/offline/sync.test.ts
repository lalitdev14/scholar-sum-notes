import { describe, expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { memoryStoreFactory, offlineDbName } from "./store";
import { SyncQueue } from "./sync";
import {
  persistKey,
  persistQueries,
  restoreQueries,
  shouldPersist,
  PERSIST_MAX_AGE_MS,
} from "./persist";
import { isParked } from "./outbox";
import { STUDY_OFF } from "@/lib/study-settings";
import type { Handlers, NewOp, Op } from "./types";

const offline = () => new TypeError("Failed to fetch");

function noteOp(classId: string, content: string): NewOp {
  return {
    kind: "note",
    key: `note:${classId}`,
    group: `class:${classId}`,
    payload: {
      classId,
      noteId: null,
      newNoteId: `nid-${classId}`,
      content,
      baseUpdatedAt: null,
      baseContent: null,
      editedAt: 1,
    },
  };
}
const slideOp = (id: string): NewOp => ({
  kind: "slide",
  key: `slide:${id}`,
  group: `slide:${id}`,
  payload: {
    classId: "A",
    slideId: id,
    filePath: `u/A/${id}.pdf`,
    fileName: "deck.pdf",
    title: "deck",
    contentType: "application/pdf",
    createdAt: "2026-12-01T00:00:00Z",
  },
});
const summaryOp = (classId: string): NewOp => ({
  kind: "summary",
  key: `summary:${classId}`,
  group: `class:${classId}`,
  payload: { classId },
});

/** A fake server: notes by class, slide rows by id; can be switched offline. */
function fakeServer() {
  const server = {
    online: true,
    notes: new Map<string, string>(),
    slides: new Map<string, string>(),
    calls: [] as string[],
    failNext: null as null | unknown,
    /** The write lands but the answer is lost (simulates a dropped response). */
    loseAnswerOnce: false,
  };
  const guard = () => {
    if (!server.online) throw offline();
    if (server.failNext) {
      const e = server.failNext;
      server.failNext = null;
      throw e;
    }
  };
  const lose = () => {
    if (server.loseAnswerOnce) {
      server.loseAnswerOnce = false;
      throw offline();
    }
  };
  const handlers: Handlers = {
    async note(op) {
      guard();
      server.calls.push(`note:${op.payload.content}`);
      // Idempotent: upsert by class (the real handler compares with the server copy).
      server.notes.set(op.payload.classId, op.payload.content);
      lose();
      return { note: { id: op.payload.newNoteId, content: op.payload.content, updatedAt: "T" } };
    },
    async slide(op) {
      guard();
      server.calls.push(`slide:${op.payload.slideId}`);
      // Insert with the device-chosen id: a second insert is "already exists" = done.
      if (!server.slides.has(op.payload.slideId))
        server.slides.set(op.payload.slideId, op.payload.filePath);
      lose();
    },
    async handwriting() {
      guard();
    },
    async summary(op) {
      guard();
      server.calls.push(`summary:${op.payload.classId}`);
    },
  };
  return { server, handlers };
}

async function setup() {
  const factory = memoryStoreFactory();
  const kv = await factory.open("user-1");
  const { server, handlers } = fakeServer();
  let now = 1_000;
  const clock = { tick: (ms: number) => (now += ms) };
  let id = 0;
  const queue = new SyncQueue(kv, handlers, {
    now: () => now,
    random: () => 0.5,
    newId: () => `op-${++id}`,
  });
  return { factory, kv, server, queue, clock };
}

describe("sync queue", () => {
  test("queued writes survive a 'reload' (new queue on the same store) and send in order", async () => {
    const { kv, server, queue, factory } = await setup();
    server.online = false;
    await queue.enqueue(noteOp("A", "typed offline"));
    await queue.enqueue(summaryOp("A"));
    await queue.enqueue(slideOp("s1"));
    expect((await queue.run()).offline).toBe(true);

    const reloaded = new SyncQueue(await factory.open("user-1"), fakeServerHandlers(server), {
      newId: () => crypto.randomUUID(),
    });
    expect((await reloaded.list()).map((o) => o.key)).toEqual(["note:A", "summary:A", "slide:s1"]);
    server.online = true;
    const r = await reloaded.run();
    expect(r).toMatchObject({ synced: 3, remaining: 0, offline: false });
    expect(server.calls).toEqual(["note:typed offline", "summary:A", "slide:s1"]);
    expect(await kv.entries("outbox")).toHaveLength(0);
  });

  test("typing for a while offline uploads the note once with the latest text", async () => {
    const { server, queue } = await setup();
    server.online = false;
    for (const t of ["a", "ab", "abc"]) await queue.enqueue(noteOp("A", t));
    server.online = true;
    await queue.run();
    expect(server.calls).toEqual(["note:abc"]);
  });

  test("a lost answer is retried without duplicating the note or slide", async () => {
    const { server, queue, clock } = await setup();
    await queue.enqueue(slideOp("s1"));
    server.loseAnswerOnce = true;
    expect((await queue.run()).offline).toBe(true);
    clock.tick(60_000);
    expect((await queue.run()).synced).toBe(1);
    expect(server.slides.size).toBe(1);
    expect(server.calls).toEqual(["slide:s1", "slide:s1"]);
  });

  test("no connection: stops, backs off, and retries only when due", async () => {
    const { server, queue, clock } = await setup();
    await queue.enqueue(noteOp("A", "x"));
    server.online = false;
    await queue.run();
    let [op] = await queue.list();
    expect(op!.attempts).toBe(1);
    expect(op!.nextAttemptAt).toBe(1_000 + 2_000);
    server.online = true;
    // Not due yet: nothing is sent.
    expect((await queue.run()).synced).toBe(0);
    server.online = false;
    clock.tick(2_000);
    await queue.run();
    [op] = await queue.list();
    expect(op!.attempts).toBe(2);
    expect(op!.nextAttemptAt).toBe(3_000 + 4_000);
    // retryNow (connection back) makes it due at once.
    server.online = true;
    await queue.retryNow();
    expect((await queue.run()).synced).toBe(1);
  });

  test("a refused write holds back later ops of its class but not other classes", async () => {
    const { server, queue } = await setup();
    await queue.enqueue(noteOp("A", "a"));
    await queue.enqueue(summaryOp("A"));
    await queue.enqueue(noteOp("B", "b"));
    server.failNext = { code: "42501", message: "permission denied" };
    const r = await queue.run();
    expect(r).toMatchObject({ synced: 1, failed: 1, remaining: 2 });
    expect(server.calls).toEqual(["note:b"]);
    const left = await queue.list();
    expect(left.map((o) => o.key)).toEqual(["note:A", "summary:A"]);
    expect(left[0]!.lastError).toBe("permission denied");
  });

  test("an edit made while the note is being sent is queued after it and sent next", async () => {
    const { kv, server } = await setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const sent: string[] = [];
    const handlers: Handlers = {
      ...fakeServerHandlers(server),
      async note(op: Op<"note">) {
        sent.push(op.payload.content);
        if (sent.length === 1) await gate;
        return { note: { id: "n1", content: op.payload.content, updatedAt: `T${sent.length}` } };
      },
    };
    let n = 0;
    const queue = new SyncQueue(kv, handlers, { newId: () => `x${++n}` });
    await queue.enqueue(noteOp("A", "v1"));
    const running = queue.run();
    await new Promise((r) => setTimeout(r, 5));
    await queue.enqueue(noteOp("A", "v2"));
    release();
    await running;
    expect(sent).toEqual(["v1", "v2"]);
    expect(await queue.list()).toHaveLength(0);
  });
});

function fakeServerHandlers(server: ReturnType<typeof fakeServer>["server"]): Handlers {
  // Same behaviour as fakeServer's handlers, on the given server's state.
  return {
    note: async (op) => {
      if (!server.online) throw offline();
      server.calls.push(`note:${op.payload.content}`);
      server.notes.set(op.payload.classId, op.payload.content);
    },
    slide: async (op) => {
      if (!server.online) throw offline();
      server.calls.push(`slide:${op.payload.slideId}`);
      server.slides.set(op.payload.slideId, op.payload.filePath);
    },
    handwriting: async () => {},
    summary: async (op) => {
      if (!server.online) throw offline();
      server.calls.push(`summary:${op.payload.classId}`);
    },
  };
}

describe("per-user device data", () => {
  test("each user has their own database; clearing one leaves the other", async () => {
    const factory = memoryStoreFactory();
    const a = await factory.open("user-a");
    const b = await factory.open("user-b");
    await a.put("outbox", "1", { secret: "A's note" });
    await b.put("files", "f", { name: "B's slides" });
    expect(await b.get("outbox", "1")).toBeUndefined();
    await factory.destroy("user-a");
    expect(factory.dbs.has(offlineDbName("user-a"))).toBe(false);
    expect(factory.dbs.has(offlineDbName("user-b"))).toBe(true);
    // Reopened after sign-out: empty.
    expect(await (await factory.open("user-a")).entries("outbox")).toEqual([]);
  });

  test("database names are per user and need a user", () => {
    expect(offlineDbName("u1")).not.toBe(offlineDbName("u2"));
    expect(() => offlineDbName("")).toThrow();
  });
});

describe("cached reads (query persistence)", () => {
  test("only app data is kept, under the query's own hash", () => {
    expect(shouldPersist(["my-note", "c1"])).toBe(true);
    expect(shouldPersist(["lecture-slides", "c1"])).toBe(true);
    expect(shouldPersist(["admin-overview"])).toBe(false);
    expect(shouldPersist(["nyu-search", "x"])).toBe(false);
    expect(persistKey(["my-note", "c1"])).toBe(persistKey(["my-note", "c1"]));
    expect(persistKey(["my-note", "c1"])).not.toBe(persistKey(["my-note", "c2"]));
  });

  test("saved reads come back for the same user only, never over newer data", async () => {
    const factory = memoryStoreFactory();
    const kv = await factory.open("user-a");
    const online = new QueryClient();
    const stop = persistQueries(kv, online, 0);
    await online.fetchQuery({
      queryKey: ["my-note", "c1"],
      queryFn: async () => ({ content: "<p>hi</p>" }),
    });
    await online.fetchQuery({ queryKey: ["admin-overview"], queryFn: async () => ({ x: 1 }) });
    await new Promise((r) => setTimeout(r, 10));
    stop();
    await new Promise((r) => setTimeout(r, 0));

    const restoredClient = new QueryClient();
    expect(await restoreQueries(kv, restoredClient)).toBe(1);
    expect(restoredClient.getQueryData(["my-note", "c1"])).toEqual({ content: "<p>hi</p>" });
    expect(restoredClient.getQueryData(["admin-overview"])).toBeUndefined();

    const otherUser = new QueryClient();
    await restoreQueries(await factory.open("user-b"), otherUser);
    expect(otherUser.getQueryData(["my-note", "c1"])).toBeUndefined();

    const fresher = new QueryClient();
    fresher.setQueryData(["my-note", "c1"], { content: "newer" }, { updatedAt: Date.now() + 1000 });
    await restoreQueries(kv, fresher);
    expect(fresher.getQueryData(["my-note", "c1"])).toEqual({ content: "newer" });
  });

  test("very old saved reads are dropped", async () => {
    const kv = await memoryStoreFactory().open("u");
    await kv.put("queries", persistKey(["class", "c"]), {
      queryKey: ["class", "c"],
      data: 1,
      updatedAt: 0,
    });
    const client = new QueryClient();
    expect(await restoreQueries(kv, client, PERSIST_MAX_AGE_MS + 1)).toBe(0);
  });
});

describe("ratings while study mode is off", () => {
  const review = (n: number): NewOp => ({
    kind: "review",
    key: `review:${n}`,
    group: `study-card:${n}`,
    payload: {
      reviewId: `r${n}`,
      cardId: `c${n}`,
      rating: 3,
      reviewedAt: "2026-12-23T10:00:00Z",
      reviewDay: "2026-12-23",
    },
  });

  test("are kept, ask the server once, don't hold back notes, and sync when it returns", async () => {
    const kv = await memoryStoreFactory().open("u");
    const { handlers, server } = fakeServer();
    let on = false;
    let asked = 0;
    const stored: string[] = [];
    let now = 1_000;
    const queue = new SyncQueue(
      kv,
      {
        ...handlers,
        async review(op) {
          asked++;
          if (!on) throw { code: "P0001", message: STUDY_OFF };
          stored.push(op.payload.reviewId);
        },
      },
      { now: () => now, random: () => 0.5 },
    );
    await queue.enqueue(review(1));
    await queue.enqueue(review(2));
    await queue.enqueue(noteOp("A", "typed after"));
    await queue.enqueue(review(3));

    const first = await queue.run();
    expect(first).toMatchObject({ synced: 1, failed: 3, offline: false, remaining: 3 });
    expect(server.notes.get("A")).toBe("typed after");
    expect(asked).toBe(1);
    expect((await queue.list()).every(isParked)).toBe(true);

    // Days of retries later they are still there.
    for (let i = 0; i < 30; i++) {
      now += 10 * 60_000;
      await queue.run();
    }
    expect(await queue.list()).toHaveLength(3);

    on = true;
    now += 10 * 60_000;
    expect((await queue.run()).synced).toBe(3);
    expect(stored).toEqual(["r1", "r2", "r3"]);
  });

  test("only that refusal parks a rating", () => {
    const op = { kind: "review" as const, lastError: "Failed to fetch" };
    expect(isParked(op)).toBe(false);
    expect(isParked({ kind: "note", lastError: STUDY_OFF })).toBe(false);
    expect(isParked({ kind: "review", lastError: STUDY_OFF })).toBe(true);
  });
});
