import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SyncedEvent } from "@/lib/google-calendar";

/** Connection status the browser may see (never any token). */
export type GoogleCalendarStatus = {
  /** False when the server isn't set up for Google Calendar (env vars missing). */
  configured: boolean;
  connected: boolean;
  status: "connected" | "needs_reconnect" | "error" | null;
  email: string;
  lastSyncedAt: string | null;
  message: string | null;
  /** Classes whose last Google write failed; retried automatically (and by "Retry"). */
  pendingClassSyncs: number;
};

export type GoogleCalendarOverview = {
  status: GoogleCalendarStatus;
  events: SyncedEvent[];
  /** Set when this call tried to refresh and Google failed. */
  refreshError: string | null;
};

const OverviewInput = z.object({ refresh: z.enum(["auto", "force", "none"]).default("auto") });
const ClassInput = z.object({ classId: z.string().uuid() });
const DisconnectInput = z.object({ deleteCalendar: z.boolean().default(false) });

const PENDING_MESSAGE = "Some classes couldn't sync to Google Calendar. We'll keep retrying.";

function safeMessage(err: unknown): string {
  if (err && typeof err === "object" && "name" in err) {
    if ((err as { name: string }).name === "GoogleReconnectError") {
      return "Google Calendar access was revoked or has expired. Reconnect to keep syncing.";
    }
  }
  return "Couldn't reach Google Calendar. Try again, or reconnect.";
}

/**
 * The student's Google Calendar status and synced events. `refresh`: "auto" refreshes events
 * older than ~5 minutes, "force" refreshes now and re-syncs every class, "none" only reads.
 * Never fails because of Google: errors come back in `refreshError` / `status`.
 */
export const getGoogleCalendar = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => OverviewInput.parse(input ?? {}))
  .handler(async ({ data, context }): Promise<GoogleCalendarOverview> => {
    const gc = await import("./google-calendar.server");
    const userId = context.userId;
    let refreshError: string | null = null;
    const before = await gc.getStatusForUser(userId);
    if (before.connected && data.refresh !== "none") {
      try {
        if (data.refresh === "force") {
          const r = await gc.syncAllClassesForUser(userId);
          if (r?.failed) refreshError = PENDING_MESSAGE;
        }
        await gc.refreshGoogleEventsForUser(
          userId,
          data.refresh === "force" ? { maxAgeMs: 0 } : {},
        );
      } catch (err) {
        refreshError = safeMessage(err);
        console.warn("[gcal] refresh failed", err instanceof Error ? err.name : "error");
      }
    }
    const status =
      refreshError || data.refresh !== "none" ? await gc.getStatusForUser(userId) : before;
    if (!refreshError && data.refresh === "force" && status.pendingClassSyncs) {
      refreshError = PENDING_MESSAGE;
    }
    const events = status.connected ? await gc.listStoredEvents(userId) : [];
    return { status, events, refreshError };
  });

/**
 * Starts "Connect Google Calendar": returns Google's consent URL. The OAuth `state` is signed
 * and bound to this student, and its nonce is also set in an HttpOnly cookie (CSRF check in the
 * callback).
 */
export const startGoogleCalendarConnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const gc = await import("./google-calendar.server");
    const { signState, randomToken } = await import("./crypto.server");
    const { getRequest, setCookie } = await import("@tanstack/react-start/server");
    if (!gc.isGoogleCalendarConfigured()) {
      throw new Error("Google Calendar isn't set up on this server yet.");
    }
    const request = getRequest();
    const url = new URL(request.url);
    const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
    const origin =
      request.headers.get("origin") ||
      (host ? `${proto || url.protocol.replace(":", "")}://${host}` : url.origin);
    const redirectUri = gc.redirectUriFor(origin);
    if (!redirectUri) throw new Error("Google Calendar can't be connected from this address.");
    const nonce = randomToken();
    const state = await signState(
      { u: context.userId, n: nonce, r: redirectUri },
      gc.STATE_TTL_SECONDS,
    );
    setCookie(gc.STATE_COOKIE, nonce, {
      httpOnly: true,
      secure: redirectUri.startsWith("https://"),
      sameSite: "lax",
      path: "/api/google/calendar",
      maxAge: gc.STATE_TTL_SECONDS,
    });
    const email = typeof context.claims.email === "string" ? context.claims.email : undefined;
    return {
      url: gc.buildAuthUrl({ state, redirectUri, ...(email ? { loginHint: email } : {}) }),
    };
  });

/**
 * Brings one class's Google event in line with its saved times (create / update / delete).
 * Called after a section is saved or cleared and after a class is removed. Never throws for
 * Google problems: `ok: false` and the connection is marked for reconnecting.
 */
export const syncGoogleClass = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ClassInput.parse(input))
  .handler(async ({ data, context }) => {
    const gc = await import("./google-calendar.server");
    try {
      const result = await gc.syncClassForUser(context.userId, data.classId);
      return { ok: true as const, result: result ?? "not_connected" };
    } catch (err) {
      console.warn("[gcal] class sync failed", err instanceof Error ? err.name : "error");
      return { ok: false as const, result: "failed", message: safeMessage(err) };
    }
  });

/** Disconnects Google Calendar (revoke + delete tokens and synced events), optionally deleting the calendar. */
export const disconnectGoogleCalendar = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => DisconnectInput.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const gc = await import("./google-calendar.server");
    return gc.disconnectUser(context.userId, { deleteCalendar: data.deleteCalendar });
  });
