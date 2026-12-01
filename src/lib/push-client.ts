/**
 * Browser side of push reminders (REQ-2026-11-30-class-and-meeting-push-reminders): service
 * worker registration, support detection (incl. iOS "Add to Home Screen"), and subscribing /
 * unsubscribing this device. Every function is a no-op on the server.
 */

import { deletePushSubscription, savePushSubscription } from "@/lib/reminders.functions";

export const SW_URL = "/sw.js";
/** Message the service worker posts to an open tab when a notification is clicked. */
export const SW_NAVIGATE_MESSAGE = "lectureloop:navigate";

export type PushSupport = "supported" | "ios-needs-install" | "unsupported";

const isBrowser = () => typeof window !== "undefined" && typeof navigator !== "undefined";

export function vapidPublicKey(): string {
  return (import.meta.env["VITE_VAPID_PUBLIC_KEY"] as string | undefined)?.trim() ?? "";
}

export function isIos(): boolean {
  if (!isBrowser()) return false;
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac; touch support gives it away.
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

export function isStandalone(): boolean {
  if (!isBrowser()) return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function pushSupport(): PushSupport {
  if (!isBrowser()) return "unsupported";
  const capable =
    "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  // iPhone/iPad: Web Push only works in a web app added to the Home Screen (iOS 16.4+).
  if (isIos() && !isStandalone()) return "ios-needs-install";
  return capable ? "supported" : "unsupported";
}

export function permissionState(): NotificationPermission | "unsupported" {
  return isBrowser() && "Notification" in window ? Notification.permission : "unsupported";
}

/** Registers the service worker (shows notifications, makes the app installable). */
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!isBrowser() || !("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register(SW_URL, { scope: "/" });
  } catch (err) {
    console.warn("[push] service worker registration failed", err);
    return null;
  }
}

async function readyRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!isBrowser() || !("serviceWorker" in navigator)) return null;
  const reg =
    (await navigator.serviceWorker.getRegistration("/")) ?? (await registerServiceWorker());
  if (!reg) return null;
  return navigator.serviceWorker.ready;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== "supported") return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function sameKey(sub: PushSubscription, key: Uint8Array): boolean {
  const k = sub.options?.applicationServerKey;
  if (!k) return true;
  const a = new Uint8Array(k);
  return a.length === key.length && a.every((v, i) => v === key[i]);
}

export type SubscribeOutcome = "subscribed" | "denied" | "dismissed";

/**
 * Asks for notification permission (call only from a button press), subscribes this device
 * and saves it for the signed-in student.
 */
export async function subscribeThisDevice(): Promise<SubscribeOutcome> {
  const key = vapidPublicKey();
  if (!key) throw new Error("Reminders aren't set up on this site yet.");
  const permission = await Notification.requestPermission();
  if (permission === "denied") return "denied";
  if (permission !== "granted") return "dismissed";
  const reg = await readyRegistration();
  if (!reg) throw new Error("This browser can't receive reminders.");
  const serverKey = urlBase64ToUint8Array(key);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, serverKey)) {
    await sub.unsubscribe().catch(() => {});
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: serverKey,
  });
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.["p256dh"] || !json.keys?.["auth"]) {
    throw new Error("This browser returned an incomplete push subscription.");
  }
  await savePushSubscription({
    data: {
      endpoint: json.endpoint,
      keys: { p256dh: json.keys["p256dh"], auth: json.keys["auth"] },
      userAgent: navigator.userAgent.slice(0, 500),
    },
  });
  return "subscribed";
}

/** Turns reminders off on this device only (server row + browser subscription). */
export async function unsubscribeThisDevice(): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) return;
  await deletePushSubscription({ data: { endpoint: sub.endpoint } });
  await sub.unsubscribe().catch(() => {});
}

/**
 * Before signing out: removes this device's subscription so the next person using this browser
 * doesn't get this student's reminders. Best effort, gives up after 3 seconds.
 */
export async function removeDeviceBeforeSignOut(): Promise<void> {
  try {
    await Promise.race([
      unsubscribeThisDevice(),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  } catch (err) {
    console.warn("[push] couldn't remove this device on sign-out", err);
  }
}
