import { describe, expect, test } from "bun:test";
import { resolveNoteSync } from "@/lib/offline/conflict";
import { isNetworkError } from "@/lib/offline/outbox";
import { memoryStoreFactory } from "@/lib/offline/store";
import { SyncQueue } from "@/lib/offline/sync";
import type { Handlers, Op } from "@/lib/offline/types";
import { NoteSaver, type DeviceCopy, type SaveReply, type SaverDeps } from "./typed-notes-saver";
import type { ServerCopy } from "./typed-notes";

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

type Plan = {
  before?: number;
  after?: number;
  fail?: "before" | "after" | "network" | "lost";
};

/**
 * A pretend server, clock, offline queue (the real SyncQueue and conflict rules) and class page
 * around a real NoteSaver.
 */
async function world(initial: string | null = "<p>base</p>") {
  let now = 1_000_000;
  let ids = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const w = {
    classId: "A",
    note: null as ServerCopy | null,
    offline: false,
    allowed: true,
    plans: [] as Plan[],
    writes: [] as string[],
    active: 0,
    maxActive: 0,
    creates: 0,
    drafts: new Map<string, DeviceCopy>(),
    deviceBroken: false,
  };
  const stamp = () => new Date((now += 1)).toISOString();
  const setTimer = (fn: () => void, ms: number) => {
    timers.set(++ids, { at: now + ms, fn });
    return ids;
  };
  const clearTimer = (id: unknown) => void timers.delete(id as number);
  const wait = (ms = 0) => new Promise<void>((resolve) => void setTimer(resolve, ms));

  /** Runs everything due in the next `ms`. */
  async function advance(ms: number) {
    const end = now + ms;
    await settle();
    for (;;) {
      const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next || next[1].at > end) break;
      timers.delete(next[0]);
      now = Math.max(now, next[1].at);
      next[1].fn();
      await settle();
    }
    now = Math.max(now, end);
  }

  async function request<T>(write: () => T): Promise<T> {
    if (w.offline) throw new TypeError("Failed to fetch");
    const plan = w.plans.shift() ?? {};
    w.active++;
    w.maxActive = Math.max(w.maxActive, w.active);
    try {
      await wait(plan.before ?? 1);
      if (plan.fail === "network") throw new TypeError("Failed to fetch");
      if (plan.fail === "before") throw new Error("boom");
      const result = write();
      await wait(plan.after ?? 1);
      if (plan.fail === "lost") throw new TypeError("Failed to fetch");
      if (plan.fail === "after") throw new Error("boom");
      return result;
    } finally {
      w.active--;
    }
  }
  function put(content: string): ServerCopy {
    if (!w.note) w.creates++;
    w.writes.push(content);
    w.note = { id: w.note?.id ?? `n${++ids}`, content, updatedAt: stamp() };
    return w.note;
  }

  // The offline queue, as engine.ts and handlers.ts run it.
  let ops: Op[] = [];
  const kv = await memoryStoreFactory().open("u");
  const handlers = {
    note: async (op: Op<"note">) => {
      const seen = await request(() => w.note);
      const p = op.payload;
      const plan = resolveNoteSync(
        p,
        seen && { content: seen.content, updated_at: seen.updatedAt },
      );
      if (plan.action === "none") return { note: seen! };
      const note = await request(() => {
        if (w.note?.updatedAt !== seen?.updatedAt) throw new Error("changed meanwhile");
        return put(plan.content);
      });
      return { note, conflict: plan.conflict !== null };
    },
  } as unknown as Handlers;
  let row: ServerCopy | null = null;
  const queue = new SyncQueue(kv, handlers, {
    now: () => now,
    random: () => 0.5,
    onEvent: (e) => {
      if (e.type === "done" && e.result?.note) row = e.result.note as ServerCopy;
      void refresh();
    },
  });
  async function refresh() {
    ops = await queue.list();
    page();
  }
  const queuedText = () => {
    const mine = ops.filter((o) => o.kind === "note");
    return (mine[mine.length - 1] as Op<"note"> | undefined)?.payload.content ?? null;
  };
  const sync = async () => {
    if (!w.offline) await queue.run();
    await refresh();
  };
  let queued: boolean | null = null;
  let seenRow: ServerCopy | null = null;
  /** The page's effects: new rows and queue changes reach the saver. */
  function page() {
    const isQueued = queuedText() !== null;
    if (isQueued === queued && row === seenRow) return;
    queued = isQueued;
    seenRow = row;
    if (isQueued) saver.adoptQueued(queuedText()!);
    else if (row) saver.receive(row);
    saver.poke();
  }

  const deps: SaverDeps = {
    save: ({ noteId, baseUpdatedAt, content }) =>
      request((): SaveReply => {
        const same = noteId
          ? w.note?.id === noteId && w.note.updatedAt === baseUpdatedAt
          : w.note === null;
        if (!same) return { status: "changed", note: w.note };
        const note = put(content);
        return { status: "saved", id: note.id, updatedAt: note.updatedAt };
      }),
    queue: async (copy) => {
      if (w.deviceBroken) throw new Error("no device storage");
      await queue.enqueue({
        kind: "note",
        key: "note:A",
        group: "class:A",
        payload: { ...copy, newNoteId: "x" },
      });
      await refresh();
      if (!w.offline) void sync();
    },
    queuedText,
    offline: () => w.offline,
    allowed: () => w.allowed,
    onSaved: (_id, note) => {
      row = note;
    },
    keepDraft: (id, draft) => void (draft ? w.drafts.set(id, draft) : w.drafts.delete(id)),
    isNetworkError,
    now: () => now,
    setTimer,
    clearTimer,
  };
  const saver = new NoteSaver("A", deps);
  if (initial !== null) put(initial);
  w.writes.length = 0;
  w.creates = 0;
  const load = () => {
    row = w.note;
    page();
  };
  load();
  return Object.assign(w, {
    saver,
    deps,
    advance,
    load,
    sync,
    /** The queue's own timer and the browser's "online" event. */
    online: async () => {
      w.offline = false;
      await queue.retryNow();
      void sync();
      saver.poke();
    },
    goOffline: () => {
      w.offline = true;
      saver.poke();
    },
    retryQueue: async () => {
      await queue.retryNow();
      void sync();
    },
    /** Another device saves on top of whatever the server has. */
    phone: (change: (text: string) => string) => put(change(w.note?.content ?? "")),
    summary: () => {
      w.note = { ...w.note!, updatedAt: stamp() };
    },
    server: () => w.note?.content ?? null,
    text: () => saver.getSnapshot().text,
    state: () => saver.getSnapshot(),
    queuedText,
  });
}
const p = (s: string) => `<p>${s}</p>`;

describe("autosave", () => {
  test("saves once, 3 seconds after typing stops", async () => {
    const w = await world();
    w.saver.edit(p("a"));
    await w.advance(2000);
    w.saver.edit(p("ab"));
    await w.advance(2900);
    expect(w.writes).toEqual([]);
    expect(w.state().status).toBe("unsaved");
    await w.advance(200);
    expect(w.writes).toEqual([p("ab")]);
    expect(w.state().status).toBe("saved");
    await w.advance(120_000);
    expect(w.writes).toHaveLength(1);
  });

  test("typing without a pause is saved every 30 seconds, not more", async () => {
    const w = await world();
    let text = "";
    for (let i = 0; i < 100; i++) {
      w.saver.edit(p((text += "x")));
      await w.advance(1000);
    }
    expect(w.writes).toHaveLength(3);
  });

  test("nothing changed, or typed and undone: no save", async () => {
    const w = await world();
    w.saver.edit(p("x"));
    w.saver.edit(p("base"));
    await w.advance(60_000);
    expect(w.writes).toEqual([]);
    expect(w.state().unsaved).toBe(false);
  });

  test("a cleared editor is not saved over the notes, also not when leaving (AC-6)", async () => {
    const w = await world();
    w.saver.edit("");
    await w.advance(60_000);
    expect(w.state().status).toBe("cleared");
    expect((await w.saver.save({ manual: true })).status).toBe("empty");
    await w.saver.leave();
    expect(w.server()).toBe(p("base"));
    expect(w.text()).toBe(p("base"));
  });

  test("cleared while a failing save runs: the empty text isn't queued", async () => {
    const w = await world();
    w.plans.push({ before: 1000, fail: "before" });
    w.saver.edit(p("typed"));
    await w.advance(3100);
    w.saver.edit("");
    await w.advance(60_000);
    expect(w.server()).toBe(p("base"));
    expect(w.queuedText()).toBeNull();
  });
});

describe("one save at a time (AC-5)", () => {
  test("typed during a slow save: stays, and is saved after it", async () => {
    const w = await world();
    w.plans.push({ before: 8000 });
    w.saver.edit(p("one"));
    await w.advance(3100);
    w.saver.edit(p("one two"));
    void w.saver.save({ manual: true });
    void w.saver.save();
    await w.advance(30_000);
    expect(w.writes).toEqual([p("one"), p("one two")]);
    expect(w.maxActive).toBe(1);
    expect(w.text()).toBe(p("one two"));
  });

  test("the first save makes one note, however often it is asked for", async () => {
    const w = await world(null);
    w.plans.push({ before: 2000 });
    w.saver.edit(p("first"));
    void w.saver.save({ manual: true });
    void w.saver.save({ manual: true });
    await w.advance(500);
    w.saver.edit(p("first more"));
    void w.saver.leave();
    await w.advance(30_000);
    expect(w.creates).toBe(1);
    expect(w.server()).toBe(p("first more"));
  });

  test("a refresh or summary during a save changes nothing in the editor", async () => {
    const w = await world();
    w.plans.push({ before: 1000, after: 4000 });
    w.saver.edit(p("v1"));
    await w.advance(5000);
    w.saver.edit(p("v2"));
    w.summary();
    w.load();
    expect(w.text()).toBe(p("v2"));
    expect(w.state().other).toBeNull();
    await w.advance(30_000);
    expect(w.server()).toBe(p("v2"));
    expect(w.state().status).toBe("saved");
  });
});

describe("failures (AC-8)", () => {
  test("a failed autosave goes to the device and arrives on a retry", async () => {
    const w = await world();
    w.plans.push({ fail: "before" }, { fail: "before" });
    w.saver.edit(p("typed"));
    await w.advance(3100);
    expect(w.queuedText()).toBe(p("typed"));
    expect(w.state().unsaved).toBe(false);
    await w.retryQueue();
    await w.advance(100);
    expect(w.server()).toBe(p("typed"));
    expect(w.queuedText()).toBeNull();
  });

  test.each(["after", "lost"] as const)(
    "saved but the answer was %s: no false conflict with our own text",
    async (fail) => {
      const w = await world();
      w.plans.push({ fail });
      w.saver.edit(p("v1"));
      await w.advance(3100);
      w.saver.edit(p("v2, longer"));
      await w.advance(10_000);
      expect(w.server()).toBe(p("v2, longer"));
      expect(w.text()).toBe(p("v2, longer"));
      expect(w.state().other).toBeNull();
    },
  );

  test("a manual save reports a server error, and the text is saved a little later", async () => {
    const w = await world();
    w.plans.push({ fail: "before" });
    w.saver.edit(p("typed"));
    const result = w.saver.save({ manual: true });
    await w.advance(10);
    expect((await result).status).toBe("failed");
    expect(w.state()).toMatchObject({ status: "failed", unsaved: true });
    await w.advance(6100);
    expect(w.server()).toBe(p("typed"));
  });

  test("no server and no device storage: kept, reported and tried again", async () => {
    const w = await world();
    w.deviceBroken = true;
    w.plans.push({ fail: "before" });
    w.saver.edit(p("typed"));
    await w.advance(3100);
    expect(w.state().status).toBe("failed");
    expect(w.drafts.get("A")?.content).toBe(p("typed"));
    await w.advance(10_000);
    expect(w.server()).toBe(p("typed"));
    expect(w.drafts.size).toBe(0);
  });

  test("offline in the middle of a save, more typed, back online", async () => {
    const w = await world();
    w.plans.push({ before: 500, fail: "network" });
    w.saver.edit(p("v1"));
    await w.advance(3100);
    w.goOffline();
    await w.advance(1000);
    w.saver.edit(p("v1 v2"));
    await w.advance(1000);
    expect(w.queuedText()).toBe(p("v1 v2"));
    await w.online();
    w.saver.edit(p("v1 v2 v3"));
    await w.advance(30_000);
    expect(w.server()).toBe(p("v1 v2 v3"));
    expect(w.text()).toBe(p("v1 v2 v3"));
    expect(w.creates).toBe(0);
  });
});

describe("two devices (AC-2, AC-3)", () => {
  test("no unsaved edits: the other device's copy appears", async () => {
    const w = await world();
    w.phone(() => p("phone"));
    w.load();
    expect(w.text()).toBe(p("phone"));
    await w.advance(60_000);
    expect(w.writes).toEqual([p("phone")]);
  });

  async function conflicted() {
    const w = await world();
    w.saver.edit(p("laptop"));
    w.phone(() => p("phone"));
    return w;
  }
  test("an autosave never writes over a copy it hasn't seen", async () => {
    const w = await conflicted();
    await w.advance(60_000);
    expect(w.server()).toBe(p("phone"));
    expect(w.text()).toBe(p("laptop"));
    expect(w.state()).toMatchObject({ unsaved: true, status: "unsaved" });
    expect(w.state().other?.content).toBe(p("phone"));
    expect(w.drafts.get("A")?.content).toBe(p("laptop"));
  });
  test("keep both", async () => {
    const w = await conflicted();
    w.load();
    w.saver.keepBoth();
    await w.advance(10_000);
    expect(w.server()).toStartWith(p("laptop"));
    expect(w.server()).toContain("Conflict copy");
    expect(w.server()).toEndWith(p("phone"));
    expect(w.state().other).toBeNull();
  });
  test("keep mine", async () => {
    const w = await conflicted();
    w.load();
    expect(w.saver.keepMine()).toBe(p("phone"));
    await w.advance(10_000);
    expect(w.server()).toBe(p("laptop"));
  });
  test("use the other copy, then undo", async () => {
    const w = await conflicted();
    w.load();
    const mine = w.saver.useOther();
    expect(w.text()).toBe(p("phone"));
    await w.advance(10_000);
    expect(w.server()).toBe(p("phone"));
    w.saver.update(() => mine);
    await w.advance(10_000);
    expect(w.server()).toBe(p("laptop"));
  });
  test("Save keeps both", async () => {
    const w = await conflicted();
    const result = w.saver.save({ manual: true });
    await w.advance(100);
    expect((await result).status).toBe("merged");
    expect(w.server()).toContain(p("laptop"));
    expect(w.server()).toContain(p("phone"));
  });
  test("the merged text is what an editor opened during that save starts from", async () => {
    const w = await conflicted();
    w.load();
    w.plans.push({ before: 1000 });
    void w.saver.save({ manual: true });
    await w.advance(100);
    expect(w.active).toBe(1);
    expect(w.text()).toContain(p("phone"));
  });
  test("leaving without choosing keeps both", async () => {
    const w = await conflicted();
    void w.saver.leave();
    await w.advance(10_000);
    expect(w.server()).toContain(p("laptop"));
    expect(w.server()).toContain(p("phone"));
    expect(w.drafts.size).toBe(0);
  });
  test("deleted on the other device: unsaved text is saved as a new note", async () => {
    const w = await world();
    w.saver.edit(p("still typing"));
    w.note = null;
    await w.advance(10_000);
    expect(w.server()).toBe(p("still typing"));
  });
});

describe("deleting", () => {
  test("waits for a running save, and nothing brings the notes back", async () => {
    const w = await world();
    w.plans.push({ before: 2000 });
    w.saver.edit(p("v1"));
    await w.advance(3100);
    w.saver.edit(p("v2"));
    const stale = w.note!;
    const removed = w.saver.remove(async () => {
      expect(w.active).toBe(0);
      w.note = null;
    });
    await w.advance(2100);
    await removed;
    await w.advance(120_000);
    expect(w.note).toBeNull();
    expect(w.text()).toBe("");
    expect(w.drafts.size).toBe(0);
    expect(stale.content).toBe(p("base"));
  });
  test("a delete that fails leaves the text, and it is still saved", async () => {
    const w = await world();
    w.saver.edit(p("typed"));
    await expect(w.saver.remove(() => Promise.reject(new Error("no")))).rejects.toThrow("no");
    expect(w.text()).toBe(p("typed"));
    await w.advance(10_000);
    expect(w.server()).toBe(p("typed"));
  });
});

describe("leaving and signing out (AC-7, AC-8)", () => {
  test("leaving saves at once", async () => {
    const w = await world();
    w.saver.edit(p("typed"));
    void w.saver.leave();
    await w.advance(10);
    expect(w.server()).toBe(p("typed"));
  });
  test("unsaved text is in the draft within half a second, and gone once saved", async () => {
    const w = await world();
    w.saver.edit(p("typed"));
    await w.advance(450);
    expect(w.drafts.get("A")).toMatchObject({ content: p("typed"), baseContent: p("base") });
    await w.advance(10_000);
    expect(w.drafts.size).toBe(0);
  });
  test("signed out: nothing is saved or kept", async () => {
    const w = await world();
    w.saver.edit(p("secret"));
    await w.advance(450);
    w.saver.abandon();
    expect(w.drafts.size).toBe(0);
    await w.advance(120_000);
    await w.saver.leave();
    expect(w.writes).toEqual([]);
  });
  test("another student signed in: no save, also not through the queue", async () => {
    const w = await world();
    w.saver.edit(p("secret"));
    w.allowed = false;
    await w.advance(120_000);
    await w.saver.leave();
    expect((await w.saver.save({ manual: true })).status).toBe("failed");
    expect(w.writes).toEqual([]);

    const v = await world();
    v.plans.push({ before: 1000, fail: "before" });
    v.saver.edit(p("secret"));
    await v.advance(3100);
    v.allowed = false;
    await v.advance(60_000);
    expect(v.queuedText()).toBeNull();
    expect(v.writes).toEqual([]);
  });
});

test("whatever happens in whatever order, no typed text is lost", async () => {
  // A small repeatable random generator, so a failure can be run again by its seed.
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let seed = 1; seed <= 400; seed++) {
    const rnd = random(seed);
    const pick = (n: number) => Math.floor(rnd() * n);
    const w = await world(seed % 4 ? p("base") : null);
    const typed: string[] = [];
    const log: string[] = [];
    for (let step = 0; step < 25; step++) {
      const token = `t${step}.`;
      const kind = pick(12);
      log.push(`${kind}`);
      if (kind < 5) {
        typed.push(token);
        w.saver.edit(rnd() < 0.7 ? w.text() + p(token) : p(token) + w.text());
      } else if (kind === 5) {
        typed.push(`o${token}`);
        w.phone((t) => t + p(`o${token}`));
      } else if (kind === 6) w.load();
      else if (kind === 7) {
        if (w.offline) await w.online();
        else w.goOffline();
      } else if (kind === 8) void w.saver.save({ manual: true });
      else if (kind === 9) void w.saver.leave();
      else if (kind === 10) {
        const fail = (["before", "after", "network", "lost", undefined] as const)[pick(5)];
        w.plans.push({ before: pick(5000), after: pick(3000), ...(fail ? { fail } : {}) });
      } else if (w.note) w.summary();
      await w.advance(pick(3) === 0 ? pick(8000) : pick(600));
    }
    // Everything calms down; the student answers the notice.
    w.plans.length = 0;
    for (let i = 0; i < 6; i++) {
      await w.online();
      await w.advance(70_000);
      w.load();
      if (w.state().other) w.saver.keepBoth();
    }
    const where = `seed ${seed}: ${log.join(" ")}\nserver ${w.server()}\neditor ${w.text()}`;
    for (const t of typed) {
      if (!w.server()?.includes(p(t))) throw new Error(`${t} is not on the server, ${where}`);
      if (!w.text().includes(p(t))) throw new Error(`${t} is not in the editor, ${where}`);
    }
    if (typed.length) expect(w.state()).toMatchObject({ unsaved: false, other: null });
    expect(w.maxActive, where).toBeLessThanOrEqual(2);
  }
}, 60_000);
