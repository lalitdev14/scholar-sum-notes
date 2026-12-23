/**
 * The sync queue: keeps queued writes in the device store and sends them, oldest first, when
 * there is a connection. Browser-free (store, handlers and clock are passed in), so it is
 * unit-tested in sync.test.ts; `engine.ts` wires it to the browser.
 */
import {
  dueOps,
  enqueueOp,
  errorMessage,
  isNetworkError,
  isParked,
  markFailed,
  rebaseAfter,
  sortOps,
} from "./outbox";
import type { KV } from "./store";
import type { Handlers, NewOp, Op, OpResult } from "./types";

export type RunSummary = {
  synced: number;
  failed: number;
  /** The run stopped because there was no connection. */
  offline: boolean;
  /** Ops still waiting afterwards. */
  remaining: number;
};

export type SyncEvent =
  | { type: "change" }
  | { type: "start"; op: Op }
  | { type: "done"; op: Op; result: OpResult | void }
  | { type: "fail"; op: Op; error: unknown; network: boolean };

type Options = {
  now?: () => number;
  random?: () => number;
  newId?: () => string;
  onEvent?: (e: SyncEvent) => void;
  /** Runs `fn` while no other tab changes the same outbox. */
  exclusive?: <T>(fn: () => Promise<T>) => Promise<T>;
};

export class SyncQueue {
  private now: () => number;
  private random: () => number;
  private newId: () => string;
  private onEvent: (e: SyncEvent) => void;
  private exclusive: <T>(fn: () => Promise<T>) => Promise<T>;
  private seq = 0;
  private running: Promise<RunSummary> | null = null;
  private again = false;
  /** The op being sent right now (never merged into). */
  inflightId: string | null = null;
  /** Serialises writes to the outbox store. */
  private lock: Promise<unknown> = Promise.resolve();

  constructor(
    private kv: KV,
    private handlers: Handlers,
    opts: Options = {},
  ) {
    this.now = opts.now ?? Date.now;
    this.random = opts.random ?? Math.random;
    this.newId = opts.newId ?? (() => crypto.randomUUID());
    this.onEvent = opts.onEvent ?? (() => {});
    this.exclusive = opts.exclusive ?? ((fn) => fn());
  }

  private locked<T>(fn: () => Promise<T>): Promise<T> {
    const run = () => this.exclusive(fn);
    const next = this.lock.then(run, run);
    this.lock = next.catch(() => {});
    return next;
  }

  async list(): Promise<Op[]> {
    const rows = await this.kv.entries<Op>("outbox");
    const ops = sortOps(rows.map(([, op]) => op));
    this.seq = Math.max(this.seq, ...ops.map((o) => o.seq + 1), 0);
    return ops;
  }

  /** Queues a write (or updates the waiting one for the same item). */
  enqueue(next: NewOp): Promise<Op> {
    return this.locked(async () => {
      const ops = await this.list();
      const { op } = enqueueOp(ops, next, {
        now: this.now(),
        id: this.newId(),
        seq: this.seq++,
        inflightId: this.inflightId,
      });
      await this.kv.put("outbox", op.id, op);
      // A run in progress picks it up before it finishes.
      if (this.running) this.again = true;
      this.onEvent({ type: "change" });
      return op;
    });
  }

  remove(id: string): Promise<void> {
    return this.locked(async () => {
      await this.kv.delete("outbox", id);
      this.onEvent({ type: "change" });
    });
  }

  /** Makes every waiting op due now (e.g. the connection just came back). */
  retryNow(): Promise<void> {
    return this.locked(async () => {
      for (const op of await this.list()) {
        if (op.nextAttemptAt > 0) await this.kv.put("outbox", op.id, { ...op, nextAttemptAt: 0 });
      }
    });
  }

  /** Sends due ops. Concurrent calls share one run (and trigger one more afterwards). */
  run(): Promise<RunSummary> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      const total: RunSummary = {
        synced: 0,
        failed: 0,
        offline: false,
        remaining: 0,
      };
      try {
        do {
          this.again = false;
          const r = await this.runOnce();
          total.synced += r.synced;
          total.failed += r.failed;
          total.offline = r.offline;
          total.remaining = r.remaining;
          if (r.offline) break;
        } while (this.again);
      } finally {
        this.running = null;
      }
      return total;
    })();
    return this.running;
  }

  private async runOnce(): Promise<RunSummary> {
    const summary: RunSummary = {
      synced: 0,
      failed: 0,
      offline: false,
      remaining: 0,
    };
    const held = new Set<string>();
    /** Study mode is off: the other ratings of this run wait too, without asking for each. */
    let studyOff: unknown = null;
    for (const planned of dueOps(await this.list(), this.now())) {
      if (held.has(planned.group)) continue;
      // Read it again: a newer edit may have updated it since the run started.
      const op = await this.kv.get<Op>("outbox", planned.id);
      if (!op) continue;
      this.inflightId = op.id;
      this.onEvent({ type: "start", op });
      try {
        if (studyOff && op.kind === "review") throw studyOff;
        const handler = this.handlers[op.kind] as (op: Op) => Promise<OpResult | void>;
        const result = await handler(op);
        await this.locked(async () => {
          const current = await this.kv.get<Op>("outbox", op.id);
          await this.kv.delete("outbox", op.id);
          // Another tab added newer text to it while it was sent: that is still to be sent.
          if (
            current?.kind === "note" &&
            op.kind === "note" &&
            current.payload.content !== op.payload.content
          ) {
            const id = this.newId();
            await this.kv.put("outbox", id, { ...current, id });
          }
          const rest = await this.list();
          for (const o of rebaseAfter(rest, op, result)) {
            const before = rest.find((r) => r.id === o.id);
            if (before !== o) await this.kv.put("outbox", o.id, o);
          }
        });
        this.inflightId = null;
        summary.synced++;
        this.onEvent({ type: "done", op, result });
      } catch (error) {
        const network = isNetworkError(error);
        await this.locked(async () => {
          const current = (await this.kv.get<Op>("outbox", op.id)) ?? op;
          const failed = markFailed(current, error, this.now(), this.random);
          if (isParked(failed)) studyOff = error;
          await this.kv.put("outbox", op.id, failed);
        });
        this.inflightId = null;
        this.onEvent({ type: "fail", op, error, network });
        if (network) {
          summary.offline = true;
          break;
        }
        console.warn("[offline] sync failed", op.kind, errorMessage(error));
        summary.failed++;
        held.add(op.group);
      }
    }
    summary.remaining = (await this.list()).length;
    this.onEvent({ type: "change" });
    return summary;
  }
}
