/**
 * Class → Google sync against mocked Google and an in-memory stand-in for the Supabase admin
 * client: changed times update the event in place, and failed writes are kept pending and
 * retried by the automatic refresh.
 */
import { beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { base64UrlEncode } from "./crypto.server";

type Row = Record<string, unknown>;
const db: Record<string, Row[]> = {};
const KEYS: Record<string, string[]> = {
  class_calendar_events: ["user_id", "class_id", "slot"],
  class_calendar_pending: ["user_id", "class_id"],
  calendar_events: ["user_id", "google_event_id"],
  google_calendar_connections: ["user_id"],
};

/** Minimal PostgREST-style query builder over `db`. */
function from(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let op: "select" | "update" | "delete" | "upsert" = "select";
  let payload: Row | Row[] = {};
  let single = false;
  const rows = () => (db[table] ??= []);
  const run = () => {
    const match = (r: Row) => filters.every((f) => f(r));
    if (op === "select") {
      const data = rows()
        .filter(match)
        .map((r) => ({ ...r }));
      return { data: single ? (data[0] ?? null) : data, error: null };
    }
    if (op === "update") {
      for (const r of rows().filter(match)) Object.assign(r, payload);
      return { data: null, error: null };
    }
    if (op === "delete") {
      db[table] = rows().filter((r) => !match(r));
      return { data: null, error: null };
    }
    const keys = KEYS[table]!;
    for (const p of Array.isArray(payload) ? payload : [payload]) {
      const found = rows().find((r) => keys.every((k) => r[k] === p[k]));
      if (found) Object.assign(found, p);
      else rows().push({ ...p });
    }
    return { data: null, error: null };
  };
  const b = {
    select: () => b,
    update: (p: Row) => ((op = "update"), (payload = p), b),
    delete: () => ((op = "delete"), b),
    upsert: (p: Row | Row[]) => ((op = "upsert"), (payload = p), b),
    eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), b),
    in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), b),
    lt: (k: string, v: string) => (filters.push((r) => String(r[k]) < v), b),
    gte: () => b,
    or: () => b,
    order: () => b,
    limit: () => b,
    maybeSingle: () => ((single = true), b),
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve(run()).then(res, rej),
  };
  return b;
}
mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from } }));

let gc: typeof import("./google-calendar.server");
let crypto2: typeof import("./crypto.server");
const USER = "u1";
const CLASS = "11111111-1111-1111-1111-111111111111";

type Call = { method: string; url: string; body: Row | null };
let calls: Call[] = [];
let failWrites = false;
let nextId = 1;

beforeAll(async () => {
  process.env["TOKEN_ENCRYPTION_KEY"] = base64UrlEncode(
    globalThis.crypto.getRandomValues(new Uint8Array(32)),
  );
  process.env["GOOGLE_OAUTH_CLIENT_ID"] = "id";
  process.env["GOOGLE_OAUTH_CLIENT_SECRET"] = "secret";
  process.env["SUPABASE_SERVICE_ROLE_KEY"] = "service";
  process.env["GOOGLE_OAUTH_BASE_URL"] = "http://oauth";
  process.env["GOOGLE_API_BASE_URL"] = "http://api";
  gc = await import("./google-calendar.server");
  crypto2 = await import("./crypto.server");
});

beforeEach(async () => {
  for (const k of Object.keys(db)) delete db[k];
  calls = [];
  failWrites = false;
  nextId = 1;
  db["google_calendar_connections"] = [
    {
      user_id: USER,
      google_email: "s@nyu.edu",
      encrypted_refresh_token: await crypto2.encryptSecret("rt"),
      encrypted_access_token: await crypto2.encryptSecret("at"),
      access_token_expires_at: new Date(Date.now() + 3600_000).toISOString(),
      scopes: "",
      lc_calendar_id: "cal1",
      status: "connected",
      last_error: null,
      last_synced_at: null,
      created_at: new Date().toISOString(),
    },
  ];
  db["enrollments"] = [{ user_id: USER, class_id: CLASS }];
  db["classes"] = [{ id: CLASS, subject: "Calculus I", code: "MATH-UA 121", deleted_at: null }];
  db["class_sections"] = [
    {
      user_id: USER,
      class_id: CLASS,
      meetings: [
        { day: 1, start: 840, end: 915 },
        { day: 3, start: 840, end: 915 },
      ],
      start_date: "2027-01-20",
      end_date: "2027-05-05",
    },
  ];
  gc.setGoogleHttpFetch(async (url, init) => {
    const method = init.method ?? "GET";
    calls.push({
      method,
      url,
      body:
        typeof init.body === "string" && init.body.startsWith("{") ? JSON.parse(init.body) : null,
    });
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (url.includes("/events?")) return json({ items: [] });
    if (method === "GET") return json({ id: "cal1" });
    if (failWrites) return json({ error: { errors: [{ reason: "backendError" }] } }, 503);
    if (method === "POST") return json({ id: `ev${nextId++}` });
    if (method === "PUT") return json({ id: decodeURIComponent(url.split("/events/")[1]!) });
    return new Response(null, { status: 204 });
  });
});

const writes = () => calls.filter((c) => c.method !== "GET");
const meetings = (start: number, end: number) => [
  { day: 1, start, end },
  { day: 3, start, end },
];

describe("class sync", () => {
  test("first sync creates one event and links it", async () => {
    expect(await gc.syncClassForUser(USER, CLASS)).toBe("created");
    expect(writes().map((c) => c.method)).toEqual(["POST"]);
    expect(db["class_calendar_events"]).toEqual([
      expect.objectContaining({ class_id: CLASS, slot: "840-915", google_event_id: "ev1" }),
    ]);
  });

  test("changing the times updates the same event in place (PUT, no POST/DELETE)", async () => {
    await gc.syncClassForUser(USER, CLASS);
    calls = [];
    db["class_sections"]![0]!["meetings"] = meetings(600, 675);
    expect(await gc.syncClassForUser(USER, CLASS)).toBe("updated");
    expect(writes().map((c) => c.method)).toEqual(["PUT"]);
    expect(writes()[0]!.url).toContain("/events/ev1");
    expect((writes()[0]!.body as { start: { dateTime: string } }).start.dateTime).toBe(
      "2027-01-21T10:00:00",
    );
    expect(db["class_calendar_events"]).toEqual([
      expect.objectContaining({ slot: "600-675", google_event_id: "ev1" }),
    ]);
  });

  test("going from one slot to two keeps the event and creates only one more", async () => {
    await gc.syncClassForUser(USER, CLASS);
    calls = [];
    db["class_sections"]![0]!["meetings"] = [
      { day: 1, start: 840, end: 915 },
      { day: 3, start: 600, end: 660 },
    ];
    await gc.syncClassForUser(USER, CLASS);
    expect(
      writes()
        .map((c) => c.method)
        .sort(),
    ).toEqual(["POST", "PUT"]);
    expect((db["class_calendar_events"] ?? []).map((r) => r["google_event_id"]).sort()).toEqual([
      "ev1",
      "ev2",
    ]);
  });

  test("clearing the times deletes the event", async () => {
    await gc.syncClassForUser(USER, CLASS);
    calls = [];
    db["class_sections"] = [];
    expect(await gc.syncClassForUser(USER, CLASS)).toBe("deleted");
    expect(writes().map((c) => c.method)).toEqual(["DELETE"]);
    expect(db["class_calendar_events"]).toEqual([]);
  });

  test("a failed write is kept pending, survives a read refresh, and is retried by it", async () => {
    await gc.syncClassForUser(USER, CLASS);
    db["class_sections"]![0]!["meetings"] = meetings(600, 675);
    failWrites = true;
    await expect(gc.syncClassForUser(USER, CLASS)).rejects.toBeInstanceOf(gc.GoogleApiError);
    expect(db["class_calendar_pending"]).toEqual([
      expect.objectContaining({ class_id: CLASS, attempts: 1 }),
    ]);
    let status = await gc.getStatusForUser(USER);
    expect(status.pendingClassSyncs).toBe(1);

    // Google reads work but writes still fail: refresh retries, class stays pending and flagged.
    const r1 = await gc.refreshGoogleEventsForUser(USER);
    expect(r1.status).toBe("refreshed");
    status = await gc.getStatusForUser(USER);
    expect(status.status).toBe("connected");
    expect(status.pendingClassSyncs).toBe(1);
    expect(status.message).toMatch(/couldn't sync/);
    expect(db["class_calendar_pending"]![0]!["attempts"]).toBe(2);

    // A pending class makes the next automatic refresh run even though events are fresh.
    failWrites = false;
    calls = [];
    const r2 = await gc.refreshGoogleEventsForUser(USER);
    expect(r2.status).toBe("refreshed");
    expect(writes().map((c) => c.method)).toEqual(["PUT"]);
    expect(db["class_calendar_pending"]).toEqual([]);
    status = await gc.getStatusForUser(USER);
    expect(status.pendingClassSyncs).toBe(0);
    expect(status.message).toBeNull();

    // Nothing pending and fresh → no Google calls.
    calls = [];
    expect((await gc.refreshGoogleEventsForUser(USER)).status).toBe("fresh");
    expect(calls).toHaveLength(0);
  });

  test("disconnect removes pending rows", async () => {
    db["class_calendar_pending"] = [{ user_id: USER, class_id: CLASS, attempts: 1 }];
    await gc.disconnectUser(USER, { deleteCalendar: false });
    expect(db["class_calendar_pending"]).toEqual([]);
    expect(db["google_calendar_connections"]).toEqual([]);
  });
});
