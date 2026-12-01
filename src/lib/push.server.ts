/**
 * Web Push sending, server side only (REQ-2026-11-30-class-and-meeting-push-reminders).
 *
 * Uses the `web-push` package to encrypt the payload and sign the VAPID header
 * (`generateRequestDetails`), then sends it with `fetch`. Tests swap the whole sender with
 * `setPushSender`, or only the HTTP call with `setPushHttpFetch`.
 *
 * Env (server only): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto: or https: URL).
 * The browser gets the same public key from VITE_VAPID_PUBLIC_KEY.
 */

import { generateRequestDetails } from "web-push";
import type { PushPayload } from "@/lib/reminders";

export type StoredSubscription = { endpoint: string; p256dh: string; auth: string };

export type PushResult = {
  ok: boolean;
  statusCode: number;
  /** The push service says the subscription no longer exists (404/410): delete it. */
  gone: boolean;
};

export type PushSender = (
  sub: StoredSubscription,
  payload: PushPayload,
  opts: { ttlSeconds: number },
) => Promise<{ statusCode: number }>;

export type HttpFetch = (url: string, init: RequestInit) => Promise<Response>;

const defaultFetch: HttpFetch = (url, init) => fetch(url, init);
let httpFetch: HttpFetch = defaultFetch;
/** Replaces the HTTP call to the push service (tests); null restores `fetch`. */
export function setPushHttpFetch(fn: HttpFetch | null) {
  httpFetch = fn ?? defaultFetch;
}

let customSender: PushSender | null = null;
/** Replaces the whole push sender (tests); null restores the real one. */
export function setPushSender(fn: PushSender | null) {
  customSender = fn;
}

export const PUSH_TIMEOUT_MS = 10_000;

function env(name: string) {
  return process.env[name]?.trim() ?? "";
}

/** Test mode (never in production): allows faking the clock and http://localhost endpoints. */
export function isRemindersTestMode() {
  return env("REMINDERS_TEST_MODE") === "1";
}

export function isPushConfigured(): boolean {
  return !!(env("VAPID_PUBLIC_KEY") && env("VAPID_PRIVATE_KEY") && env("VAPID_SUBJECT"));
}

/** Hosts of the browsers' push services (Chrome/Edge/Android, Firefox, Safari/iOS, Windows). */
const PUSH_HOST_SUFFIXES = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
];

/**
 * Only real push-service URLs are accepted (so the server never posts to arbitrary hosts).
 * In test mode, http(s)://localhost and 127.0.0.1 are accepted too (mock push service).
 */
export function isAllowedEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (isRemindersTestMode() && ["localhost", "127.0.0.1"].includes(url.hostname)) {
    return url.protocol === "http:" || url.protocol === "https:";
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
}

const realSender: PushSender = async (sub, payload, { ttlSeconds }) => {
  const details = generateRequestDetails(
    { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
    JSON.stringify(payload),
    {
      vapidDetails: {
        subject: env("VAPID_SUBJECT"),
        publicKey: env("VAPID_PUBLIC_KEY"),
        privateKey: env("VAPID_PRIVATE_KEY"),
      },
      TTL: ttlSeconds,
      urgency: "high",
    },
  );
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(details.headers ?? {})) {
    if (k.toLowerCase() === "content-length") continue; // fetch sets it
    headers[k] = String(v);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PUSH_TIMEOUT_MS);
  try {
    const res = await httpFetch(details.endpoint, {
      method: details.method ?? "POST",
      headers,
      body: details.body ? new Uint8Array(details.body) : null,
      signal: controller.signal,
    });
    await res.body?.cancel().catch(() => {});
    return { statusCode: res.status };
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Sends one push. Never throws: network errors come back as statusCode 0. `gone` is true for
 * 404/410, meaning the subscription should be deleted.
 */
export async function sendPush(
  sub: StoredSubscription,
  payload: PushPayload,
  opts: { ttlSeconds?: number } = {},
): Promise<PushResult> {
  const ttlSeconds = Math.max(60, Math.round(opts.ttlSeconds ?? 15 * 60));
  if (!customSender && !isAllowedEndpoint(sub.endpoint)) {
    // An endpoint we would never have saved; treat it as gone so it's cleaned up.
    return { ok: false, statusCode: 410, gone: true };
  }
  try {
    const { statusCode } = await (customSender ?? realSender)(sub, payload, { ttlSeconds });
    return {
      ok: statusCode >= 200 && statusCode < 300,
      statusCode,
      gone: statusCode === 404 || statusCode === 410,
    };
  } catch (err) {
    console.warn("[push] send failed", err instanceof Error ? err.name : "error");
    return { ok: false, statusCode: 0, gone: false };
  }
}

const utf8 = new TextEncoder();

/** Constant-time string comparison (for shared secrets such as the scheduler secret). */
export function safeEqual(a: string, b: string): boolean {
  const x = utf8.encode(a);
  const y = utf8.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
