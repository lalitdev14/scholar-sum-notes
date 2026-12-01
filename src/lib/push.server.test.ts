import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { createECDH, randomBytes } from "node:crypto";
import { generateVAPIDKeys } from "web-push";
import {
  isAllowedEndpoint,
  safeEqual,
  sendPush,
  setPushHttpFetch,
  setPushSender,
} from "./push.server";
import { testPayload } from "./reminders";

// A browser-like subscription: P-256 public key + 16-byte auth secret (base64url).
function fakeSubscription(endpoint: string) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    endpoint,
    p256dh: ecdh.getPublicKey().toString("base64url"),
    auth: randomBytes(16).toString("base64url"),
  };
}

beforeAll(() => {
  const keys = generateVAPIDKeys();
  process.env["VAPID_PUBLIC_KEY"] = keys.publicKey;
  process.env["VAPID_PRIVATE_KEY"] = keys.privateKey;
  process.env["VAPID_SUBJECT"] = "mailto:test@example.com";
  delete process.env["REMINDERS_TEST_MODE"];
});
afterEach(() => {
  setPushHttpFetch(null);
  setPushSender(null);
  delete process.env["REMINDERS_TEST_MODE"];
});

describe("isAllowedEndpoint", () => {
  test("real push services only", () => {
    expect(isAllowedEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isAllowedEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x")).toBe(true);
    expect(isAllowedEndpoint("https://web.push.apple.com/QF")).toBe(true);
    expect(isAllowedEndpoint("https://wns2-par02p.notify.windows.com/w/?token=x")).toBe(true);
    expect(isAllowedEndpoint("http://fcm.googleapis.com/fcm/send/abc")).toBe(false);
    expect(isAllowedEndpoint("https://evil.example.com/fcm.googleapis.com")).toBe(false);
    expect(isAllowedEndpoint("https://fcm.googleapis.com.evil.com/x")).toBe(false);
    expect(isAllowedEndpoint("http://localhost:9999/push/1")).toBe(false);
    expect(isAllowedEndpoint("not a url")).toBe(false);
  });
  test("localhost only in test mode", () => {
    process.env["REMINDERS_TEST_MODE"] = "1";
    expect(isAllowedEndpoint("http://localhost:9999/push/1")).toBe(true);
    expect(isAllowedEndpoint("http://127.0.0.1:9999/push/1")).toBe(true);
  });
});

describe("sendPush", () => {
  test("encrypts the payload and signs with VAPID", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    setPushHttpFetch(async (url, init) => {
      seen = { url, init };
      return new Response(null, { status: 201 });
    });
    const sub = fakeSubscription("https://fcm.googleapis.com/fcm/send/abc");
    const r = await sendPush(sub, testPayload(), { ttlSeconds: 600 });
    expect(r).toEqual({ ok: true, statusCode: 201, gone: false });
    expect(seen!.url).toBe(sub.endpoint);
    const headers = seen!.init.headers as Record<string, string>;
    expect(headers["Content-Encoding"]).toBe("aes128gcm");
    expect(headers["TTL"]).toBe("600");
    expect(headers["Urgency"]).toBe("high");
    expect(headers["Authorization"]).toMatch(/^vapid t=.+, k=.+$/);
    const body = seen!.init.body as Uint8Array;
    expect(body.byteLength).toBeGreaterThan(50);
    // The payload is encrypted, not sent as plain text.
    expect(Buffer.from(body).toString("utf8")).not.toContain("LectureLoop");
  });

  test("404 and 410 mean gone; 500 and network errors don't", async () => {
    const sub = fakeSubscription("https://fcm.googleapis.com/fcm/send/abc");
    for (const [status, gone] of [
      [404, true],
      [410, true],
      [500, false],
      [429, false],
    ] as const) {
      setPushHttpFetch(async () => new Response(null, { status }));
      const r = await sendPush(sub, testPayload());
      expect(r).toEqual({ ok: false, statusCode: status, gone });
    }
    setPushHttpFetch(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await sendPush(sub, testPayload())).toEqual({ ok: false, statusCode: 0, gone: false });
  });

  test("never posts to a host that isn't a push service", async () => {
    let called = false;
    setPushHttpFetch(async () => {
      called = true;
      return new Response(null, { status: 201 });
    });
    const r = await sendPush(fakeSubscription("https://internal.example/x"), testPayload());
    expect(called).toBe(false);
    expect(r.gone).toBe(true);
  });

  test("the whole sender can be replaced (tests)", async () => {
    const sent: string[] = [];
    setPushSender(async (sub, payload) => {
      sent.push(`${sub.endpoint} ${payload.title}`);
      return { statusCode: 201 };
    });
    const r = await sendPush(fakeSubscription("mock://device-a"), testPayload());
    expect(r.ok).toBe(true);
    expect(sent).toEqual(["mock://device-a LectureLoop reminders are on"]);
  });
});

describe("safeEqual (scheduler secret check)", () => {
  test("equal strings match, anything else doesn't", () => {
    expect(safeEqual("s3cret", "s3cret")).toBe(true);
    expect(safeEqual("s3cret", "s3creT")).toBe(false);
    expect(safeEqual("s3cret", "s3cret!")).toBe(false);
    expect(safeEqual("", "x")).toBe(false);
  });
});

describe("test notification text", () => {
  test("mentions classes only", () => {
    const p = testPayload();
    expect(p.body).toContain("each class");
    expect(p.body.toLowerCase()).not.toContain("meeting");
  });
});
