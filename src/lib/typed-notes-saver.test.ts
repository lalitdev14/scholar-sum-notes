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

/** What one device or tab goes through. */
type Situation = {
  offline: boolean;
  allowed: boolean;
  plans: Plan[];
  active: number;
  maxActive: number;
  drafts: Map<string, DeviceCopy>;
  deviceBroken: boolean;
};
const situation = (): Situation => ({
  offline: false,
  allowed: true,
  plans: [],
  active: 0,
  maxActive: 0,
  drafts: new Map(),
  deviceBroken: false,
});

/**
 * A pretend server, clock, offline queue (the real SyncQueue and merge rules) and class page
 * around a real NoteSaver. `open()` opens the same class on another device.
 */
async function world(initial: string | null = "<p>base</p>") {
  let now = 1_000_000;
  let ids = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const w = {
    ...situation(),
    classId: "A",
    note: null as ServerCopy | null,
    writes: [] as string[],
    looks: 0,
    creates: 0,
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

  async function request<T>(d: Situation, write: () => T): Promise<T> {
    if (d.offline) throw new TypeError("Failed to fetch");
    const plan = d.plans.shift() ?? {};
    d.active++;
    d.maxActive = Math.max(d.maxActive, d.active);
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
      d.active--;
    }
  }
  function put(content: string): ServerCopy {
    if (!w.note) w.creates++;
    w.writes.push(content);
    w.note = { id: w.note?.id ?? `n${++ids}`, content, updatedAt: stamp() };
    return w.note;
  }

  if (initial !== null) put(initial);
  w.writes.length = 0;
  w.creates = 0;
  const main = await device(w);
  const open = async () => {
    const d = situation();
    return Object.assign(d, await device(d));
  };

  async function device(d: Situation) {
    // The offline queue, as engine.ts and handlers.ts run it.
    let ops: Op[] = [];
    const kv = await memoryStoreFactory().open("u");
    const handlers = {
      note: async (op: Op<"note">) => {
        const seen = await request(d, () => w.note);
        const plan = resolveNoteSync(
          op.payload,
          seen && { content: seen.content, updated_at: seen.updatedAt },
        );
        if (plan.action === "none") return { note: seen! };
        const note = await request(d, () => {
          if (w.note?.updatedAt !== seen?.updatedAt) throw new Error("changed meanwhile");
          return put(plan.content);
        });
        return { note };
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
      if (!d.offline) await queue.run();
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
        request(d, (): SaveReply => {
          const same = noteId
            ? w.note?.id === noteId && w.note.updatedAt === baseUpdatedAt
            : w.note === null;
          if (!same) return { status: "changed", note: w.note };
          const note = put(content);
          return { status: "saved", id: note.id, updatedAt: note.updatedAt };
        }),
      queue: async (copy) => {
        if (d.deviceBroken) throw new Error("no device storage");
        await queue.enqueue({
          kind: "note",
          key: "note:A",
          group: "class:A",
          payload: { ...copy, newNoteId: "x" },
        });
        await refresh();
        if (!d.offline) void sync();
      },
      queuedText,
      offline: () => d.offline,
      allowed: () => d.allowed,
      onSaved: (_id, note) => {
        row = note;
      },
      look: (_id, updatedAt) =>
        request(d, () => {
          w.looks++;
          return w.note && (w.note.updatedAt === updatedAt ? "same" : w.note);
        }),
      onGone: () => {
        row = null;
      },
      onDeleted: () => {},
      keepDraft: (id, draft) => void (draft ? d.drafts.set(id, draft) : d.drafts.delete(id)),
      isNetworkError,
      now: () => now,
      setTimer,
      clearTimer,
    };
    const saver = new NoteSaver("A", deps);
    const load = () => {
      row = w.note;
      page();
    };
    load();
    return {
      saver,
      deps,
      load,
      sync,
      /** The queue's own timer and the browser's "online" event. */
      online: async () => {
        d.offline = false;
        await queue.retryNow();
        void sync();
        saver.poke();
      },
      goOffline: () => {
        d.offline = true;
        saver.poke();
      },
      retryQueue: async () => {
        await queue.retryNow();
        void sync();
      },
      text: () => saver.getSnapshot().text,
      state: () => saver.getSnapshot(),
      queuedText,
    };
  }

  return Object.assign(w, main, {
    advance,
    open,
    /** Another device saves on top of whatever the server has. */
    phone: (change: (text: string) => string) => put(change(w.note?.content ?? "")),
    summary: () => {
      w.note = { ...w.note!, updatedAt: stamp() };
    },
    server: () => w.note?.content ?? null,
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
  const both = p("laptop") + p("phone");
  /** Unsaved text here, and another copy saved elsewhere. */
  async function changedOnBoth() {
    const w = await world();
    w.saver.edit(p("base") + p("laptop"));
    w.phone((t) => t + p("phone"));
    return w;
  }

  test("no unsaved edits: the other device's copy appears, and nothing is saved", async () => {
    const w = await world();
    w.phone(() => p("phone"));
    w.load();
    expect(w.text()).toBe(p("phone"));
    await w.advance(60_000);
    expect(w.writes).toEqual([p("phone")]);
  });
  test("an autosave that meets another copy merges the two by itself", async () => {
    const w = await changedOnBoth();
    await w.advance(60_000);
    expect(w.server()).toBe(p("base") + both);
    expect(w.text()).toBe(p("base") + both);
    expect(w.state()).toMatchObject({ unsaved: false, status: "saved" });
    expect(w.writes).toHaveLength(2);
    expect(w.drafts.size).toBe(0);
  });
  test("so does Save", async () => {
    const w = await changedOnBoth();
    const result = w.saver.save({ manual: true });
    await w.advance(100);
    expect((await result).status).toBe("saved");
    expect(w.server()).toBe(p("base") + both);
  });
  test("a copy that arrives while typing is merged and then saved", async () => {
    const w = await changedOnBoth();
    w.load();
    expect(w.text()).toBe(p("base") + both);
    expect(w.state().unsaved).toBe(true);
    await w.advance(3100);
    expect(w.server()).toBe(p("base") + both);
  });
  test("the merged text is what an editor opened during that save starts from", async () => {
    const w = await changedOnBoth();
    w.load();
    w.plans.push({ before: 1000 });
    void w.saver.save({ manual: true });
    await w.advance(100);
    expect(w.active).toBe(1);
    expect(w.text()).toContain(p("phone"));
  });
  test("leaving the page keeps both", async () => {
    const w = await changedOnBoth();
    void w.saver.leave();
    await w.advance(10_000);
    expect(w.server()).toBe(p("base") + both);
    expect(w.drafts.size).toBe(0);
  });
  test("typed offline, changed elsewhere, back online: merged (AC-3d)", async () => {
    const w = await world();
    w.goOffline();
    w.saver.edit(p("base") + p("laptop"));
    await w.advance(1000);
    w.phone((t) => t + p("phone"));
    await w.online();
    await w.advance(10_000);
    expect(w.server()).toBe(p("base") + both);
    expect(w.text()).toBe(p("base") + both);
  });
  test("another copy arriving during a slow save is not mistaken for a change of it", async () => {
    const w = await world();
    const d = await w.open();
    w.plans.push({ after: 4000 });
    w.saver.edit(p("base one"));
    await w.advance(3100);
    // Saved, but the answer is still on its way when the other device adds to it.
    d.load();
    d.saver.edit(p("base one") + p("phone"));
    void d.saver.save();
    await w.advance(10);
    w.load();
    w.saver.edit(p("base"));
    await w.advance(20_000);
    expect(w.server()).toBe(p("base") + p("phone"));
  });
  test("a word being composed is finished before anything else changes", async () => {
    const w = await world();
    let finish = () => {};
    const word = new Promise<void>((resolve) => (finish = resolve));
    let composing: Promise<void> | null = word;
    const shown: string[] = [];
    w.saver.editor.current = { apply: (html) => shown.push(html), composing: () => composing };
    w.saver.edit(p("base か"));
    w.phone((t) => t + p("phone"));
    w.load();
    await w.advance(10_000);
    expect(shown).toEqual([]);
    w.saver.edit(p("base かな"));
    composing = null;
    finish();
    await w.advance(10_000);
    expect(w.server()).toBe(p("base かな") + p("phone"));
    expect(shown[0]).toBe(w.server()!);
  });
  test("deleted on the other device: unsaved text is saved as a new note", async () => {
    const w = await world();
    w.saver.edit(p("still typing"));
    w.note = null;
    await w.advance(10_000);
    expect(w.server()).toBe(p("still typing"));
  });
});

describe("open pages keep in step (AC-3b, AC-3c)", () => {
  test("a look fetches the text only when it changed, and never saves", async () => {
    const w = await world();
    const d = await w.open();
    void d.saver.check();
    await w.advance(100);
    w.saver.edit(p("base new"));
    await w.advance(3100);
    void d.saver.check();
    await w.advance(100);
    expect(d.text()).toBe(p("base new"));
    await w.advance(120_000);
    expect(w.writes).toEqual([p("base new")]);
    expect(w.looks).toBe(2);
  });
  test("two copies that both have unsaved text settle on the same and stop", async () => {
    const w = await world();
    const d = await w.open();
    w.saver.edit(p("base") + p("laptop"));
    d.saver.edit(p("base") + p("phone"));
    for (let i = 0; i < 4; i++) {
      await w.advance(20_000);
      void w.saver.check();
      void d.saver.check();
    }
    expect(w.server()).toBe(p("base") + p("laptop") + p("phone"));
    expect(w.text()).toBe(w.server()!);
    expect(d.text()).toBe(w.server()!);
    expect(w.writes).toHaveLength(2);
  });
  test("deleted elsewhere: the open page empties and doesn't bring the notes back", async () => {
    const w = await world();
    w.note = null;
    void w.saver.check();
    await w.advance(60_000);
    expect(w.text()).toBe("");
    expect(w.state()).toMatchObject({ noteId: null, status: "idle" });
    await w.saver.leave();
    expect(w.note).toBeNull();
    expect(w.writes).toEqual([]);
  });
  test("deleted elsewhere with unsaved typing here: that is saved", async () => {
    const w = await world();
    w.saver.edit(p("still typing"));
    w.note = null;
    void w.saver.check();
    await w.advance(10_000);
    expect(w.server()).toBe(p("still typing"));
  });
  test("an old answer doesn't bring back what was deleted here", async () => {
    const w = await world();
    w.phone((t) => t + p("phone"));
    w.plans.push({ after: 1000 });
    void w.saver.check();
    await w.advance(100);
    await w.saver.remove(async () => void (w.note = null));
    await w.advance(5000);
    expect(w.text()).toBe("");
  });
  test("cleared notes show the other device's change; nothing is wiped (AC-6)", async () => {
    const w = await world();
    w.saver.edit("");
    w.phone((t) => t + p("phone"));
    void w.saver.check();
    await w.advance(60_000);
    expect(w.text()).toBe(p("base") + p("phone"));
    expect(w.server()).toBe(p("base") + p("phone"));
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

// A small repeatable random generator, so a failure can be run again by its seed.
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const SEEDS = Number(process.env.SAVER_SEEDS ?? 400);

/** `copies` open pages (and a phone that only adds) in every kind of trouble. */
async function anyOrder(copies: 1 | 2) {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rnd = random(seed);
    const pick = (n: number) => Math.floor(rnd() * n);
    const w = await world(seed % 4 ? p("base") : null);
    const pages = copies === 2 ? [w, await w.open()] : [w];
    const typed: string[] = [];
    const deleted = new Set<string>();
    const log: string[] = [];
    for (let step = 0; step < 25; step++) {
      const token = `t${step}.`;
      const at = pick(copies);
      const d = pages[at]!;
      const kind = pick(14);
      log.push(`${"ab"[at]}${kind}`);
      if (kind < 5) {
        typed.push(token);
        const text = d.text();
        const place = pick(4);
        // A new paragraph at the end or the start, or a word in the last paragraph.
        if (place < 2 || !text) d.saver.edit(text + p(token));
        else if (place === 2) d.saver.edit(p(token) + text);
        else d.saver.edit(text.replace(/<\/p>$/, ` ${token}</p>`));
      } else if (kind === 5) {
        typed.push(`o${token}`);
        w.phone((t) => t + p(`o${token}`));
      } else if (kind === 6) d.load();
      else if (kind === 7) {
        if (d.offline) await d.online();
        else d.goOffline();
      } else if (kind === 8) void d.saver.save({ manual: true });
      else if (kind === 9) void d.saver.leave();
      else if (kind === 10) {
        const fail = (["before", "after", "network", "lost", undefined] as const)[pick(5)];
        d.plans.push({ before: pick(5000), after: pick(3000), ...(fail ? { fail } : {}) });
      } else if (kind === 11) void d.saver.check();
      else if (kind === 12) {
        // Deletes a paragraph.
        const lines = d.text().match(/<p>.*?<\/p>/g) ?? [];
        const [gone] = lines.splice(pick(lines.length), 1);
        if (lines.length) {
          d.saver.edit(lines.join(""));
          for (const t of typed) if (gone!.includes(t)) deleted.add(t);
        }
      } else if (w.note) w.summary();
      await w.advance(pick(3) === 0 ? pick(8000) : pick(600));
    }
    // Everything calms down.
    for (const d of pages) d.plans.length = 0;
    const calm = async () => {
      for (const d of pages) await d.online();
      await w.advance(70_000);
      for (const d of pages) void d.saver.check();
      await w.advance(100);
    };
    for (let i = 0; i < 6; i++) await calm();
    const writes = w.writes.length;
    await calm();
    const show = pages.map((d) => `page   ${d.text()}`).join("\n");
    const where = `seed ${seed}: ${log.join(" ")}\nserver ${w.server()}\n${show}`;
    if (w.writes.length !== writes) throw new Error(`still saving, ${where}`);
    for (const d of pages) {
      if (d.text() !== (w.server() ?? "")) throw new Error(`not the same text, ${where}`);
      if (d.state().unsaved) throw new Error(`unsaved text left, ${where}`);
      if (d.maxActive > 2) throw new Error(`${d.maxActive} requests at once, ${where}`);
    }
    const words = (w.server() ?? "").replace(/<[^>]*>/g, " ").split(/\s+/);
    for (const t of typed) {
      const times = words.filter((x) => x === t).length;
      // Deleted text only comes back when it was changed on the other side.
      if (times !== 1 && !(times === 0 && deleted.has(t)))
        throw new Error(`${t} is there ${times} times, ${where}`);
    }
  }
}

test("whatever happens in whatever order, no typed text is lost", () => anyOrder(1), 60_000);
test(
  "the same with two live copies: both end with the same text and stop saving",
  () => anyOrder(2),
  60_000,
);
