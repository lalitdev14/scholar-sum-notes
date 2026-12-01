/**
 * Device storage for offline data, one IndexedDB database per signed-in user, so another
 * student on the same device never sees it and signing out deletes it in one step.
 *
 * Stores: `outbox` (queued writes), `files` (PDF slides added offline and slides viewed before),
 * `queries` (cached reads: classes, notes, slide lists, handwriting rows).
 * A tiny wrapper instead of a dependency; `memoryStoreFactory` backs the unit tests.
 */

export const STORES = ["outbox", "files", "queries"] as const;
export type StoreName = (typeof STORES)[number];

export interface KV {
  get<T>(store: StoreName, key: string): Promise<T | undefined>;
  put(store: StoreName, key: string, value: unknown): Promise<void>;
  delete(store: StoreName, key: string): Promise<void>;
  entries<T>(store: StoreName): Promise<Array<[string, T]>>;
  close(): void;
}

export interface StoreFactory {
  open(userId: string): Promise<KV>;
  /** Deletes everything stored for this user on the device. */
  destroy(userId: string): Promise<void>;
}

const DB_PREFIX = "lectureloop-offline:";
const DB_VERSION = 1;

/** The database name for a user (per-user isolation). */
export function offlineDbName(userId: string): string {
  if (!userId) throw new Error("A user id is required for offline storage.");
  return DB_PREFIX + userId;
}

/* ------------------------------------------------------------------ IndexedDB */

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

class IdbKV implements KV {
  constructor(private db: IDBDatabase) {}
  async get<T>(store: StoreName, key: string) {
    return (await req(this.db.transaction(store).objectStore(store).get(key))) as T | undefined;
  }
  async put(store: StoreName, key: string, value: unknown) {
    const tx = this.db.transaction(store, "readwrite");
    tx.objectStore(store).put(value, key);
    await txDone(tx);
  }
  async delete(store: StoreName, key: string) {
    const tx = this.db.transaction(store, "readwrite");
    tx.objectStore(store).delete(key);
    await txDone(tx);
  }
  async entries<T>(store: StoreName) {
    const os = this.db.transaction(store).objectStore(store);
    const [keys, values] = await Promise.all([req(os.getAllKeys()), req(os.getAll())]);
    return keys.map((k, i) => [String(k), values[i] as T] as [string, T]);
  }
  close() {
    this.db.close();
  }
}

export const idbStoreFactory: StoreFactory = {
  async open(userId) {
    const open = indexedDB.open(offlineDbName(userId), DB_VERSION);
    open.onupgradeneeded = () => {
      for (const s of STORES)
        if (!open.result.objectStoreNames.contains(s)) open.result.createObjectStore(s);
    };
    const db = await req(open);
    // Another tab deleting this database (sign-out) must not wait for us.
    db.onversionchange = () => db.close();
    return new IdbKV(db);
  },
  async destroy(userId) {
    await new Promise<void>((resolve) => {
      const r = indexedDB.deleteDatabase(offlineDbName(userId));
      r.onsuccess = r.onerror = r.onblocked = () => resolve();
    });
  },
};

/* ------------------------------------------------------------------ memory (tests) */

export function memoryStoreFactory(): StoreFactory & {
  dbs: Map<string, Map<StoreName, Map<string, unknown>>>;
} {
  const dbs = new Map<string, Map<StoreName, Map<string, unknown>>>();
  return {
    dbs,
    async open(userId) {
      const name = offlineDbName(userId);
      let db = dbs.get(name);
      if (!db) {
        db = new Map(STORES.map((s) => [s, new Map<string, unknown>()]));
        dbs.set(name, db);
      }
      const d = db;
      const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v));
      return {
        async get<T>(store: StoreName, key: string) {
          return clone(d.get(store)!.get(key)) as T | undefined;
        },
        async put(store, key, value) {
          d.get(store)!.set(key, clone(value));
        },
        async delete(store, key) {
          d.get(store)!.delete(key);
        },
        async entries<T>(store: StoreName) {
          return [...d.get(store)!.entries()].map(([k, v]) => [k, clone(v) as T] as [string, T]);
        },
        close() {},
      };
    },
    async destroy(userId) {
      dbs.delete(offlineDbName(userId));
    },
  };
}
