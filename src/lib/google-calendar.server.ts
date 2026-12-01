/**
 * Google Calendar two-way sync, server side only (REQ-2026-11-30-google-calendar-two-way-sync).
 * Talks to Google's REST APIs with plain `fetch`:
 *
 *   OAuth:    {GOOGLE_OAUTH_BASE_URL}/token, /revoke   (default https://oauth2.googleapis.com)
 *   Consent:  {GOOGLE_ACCOUNTS_BASE_URL}/o/oauth2/v2/auth (default https://accounts.google.com)
 *   Calendar: {GOOGLE_API_BASE_URL}/calendar/v3/...    (default https://www.googleapis.com)
 *
 * Tests swap the HTTP call with `setGoogleHttpFetch` (or point the base URLs at a mock server).
 * Tokens are stored encrypted (crypto.server.ts) in `google_calendar_connections`, which only
 * the service role can read. Never log tokens, codes or the Authorization header.
 *
 * Used by the reminders scheduler (REQ-2026-11-30-class-and-meeting-push-reminders):
 * `refreshGoogleEventsForUser(userId)` and `refreshStaleConnections()`.
 */

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptSecret, encryptSecret, hasEncryptionKey } from "@/lib/crypto.server";
import {
  AUTO_REFRESH_MS,
  EVENTS_WINDOW_DAYS,
  LC_CALENDAR_NAME,
  buildClassEvents,
  nyToday,
  pairSlots,
  parseGoogleEvent,
  type GoogleEventBody,
  type GoogleEventResource,
  type SyncedEvent,
} from "@/lib/google-calendar";
import { asMeetings } from "@/lib/meeting-times";
import { NYU_TIME_ZONE } from "@/lib/next-lecture";

// ---------------------------------------------------------------------------------------------
// Configuration

export const CALENDAR_APP_CREATED_SCOPE = "https://www.googleapis.com/auth/calendar.app.created";
export const CALENDAR_EVENTS_READONLY_SCOPE =
  "https://www.googleapis.com/auth/calendar.events.readonly";
/** Minimal set: who the account is, its own "LectureLoop classes" calendar, read primary events. */
export const GOOGLE_CALENDAR_SCOPES = [
  "openid",
  "email",
  CALENDAR_APP_CREATED_SCOPE,
  CALENDAR_EVENTS_READONLY_SCOPE,
];

/** Origins whose `/api/google/calendar/callback` is registered with Google. */
export const ALLOWED_ORIGINS = [
  "https://lectureloop.org",
  "https://www.lectureloop.org",
  "https://lectureloop-preprod.vercel.app",
  "http://localhost:8080",
];
export const CALLBACK_PATH = "/api/google/calendar/callback";
export const STATE_COOKIE = "lc_gcal_state";
export const STATE_TTL_SECONDS = 10 * 60;

const trimSlash = (s: string) => s.replace(/\/+$/, "");
const env = (name: string) => process.env[name]?.trim() || "";

export function oauthBase() {
  return trimSlash(env("GOOGLE_OAUTH_BASE_URL") || "https://oauth2.googleapis.com");
}
export function accountsBase() {
  return trimSlash(env("GOOGLE_ACCOUNTS_BASE_URL") || "https://accounts.google.com");
}
export function apiBase() {
  return trimSlash(env("GOOGLE_API_BASE_URL") || "https://www.googleapis.com");
}
export function appUrl() {
  return trimSlash(env("APP_URL") || "https://lectureloop.org");
}

/** True when the server has everything the feature needs. */
export function isGoogleCalendarConfigured(): boolean {
  return (
    !!env("GOOGLE_OAUTH_CLIENT_ID") &&
    !!env("GOOGLE_OAUTH_CLIENT_SECRET") &&
    !!env("SUPABASE_SERVICE_ROLE_KEY") &&
    hasEncryptionKey()
  );
}

/**
 * The OAuth redirect URI for a request origin: GOOGLE_OAUTH_REDIRECT_URI when set, else
 * `<origin>/api/google/calendar/callback` if the origin is allowed (or any localhost in dev).
 * Null when the origin isn't allowed.
 */
export function redirectUriFor(origin: string | null | undefined): string | null {
  const fixed = env("GOOGLE_OAUTH_REDIRECT_URI");
  if (fixed) return fixed;
  if (!origin) return null;
  const o = trimSlash(origin.toLowerCase());
  const extra = env("GOOGLE_OAUTH_ALLOWED_ORIGINS")
    .split(",")
    .map((s) => trimSlash(s.trim().toLowerCase()))
    .filter(Boolean);
  if ([...ALLOWED_ORIGINS, ...extra].includes(o) || /^http:\/\/localhost:\d+$/.test(o)) {
    return `${o}${CALLBACK_PATH}`;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// HTTP (swappable for tests)

export type HttpFetch = (url: string, init: RequestInit) => Promise<Response>;
const defaultFetch: HttpFetch = (url, init) => fetch(url, init);
let httpFetch: HttpFetch = defaultFetch;
/** Replaces the HTTP call to Google (tests); null restores `fetch`. */
export function setGoogleHttpFetch(fn: HttpFetch | null) {
  httpFetch = fn ?? defaultFetch;
}

export const GOOGLE_TIMEOUT_MS = 8000;

async function googleFetch(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GOOGLE_TIMEOUT_MS);
  try {
    return await httpFetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** The stored grant no longer works (revoked, expired or missing permission): reconnect needed. */
export class GoogleReconnectError extends Error {
  constructor(message = "Google Calendar access was revoked or has expired.") {
    super(message);
    this.name = "GoogleReconnectError";
  }
}

/** Google answered with an error status. `status` 0 = no answer (network/timeout). */
export class GoogleApiError extends Error {
  constructor(
    public status: number,
    public reason: string,
  ) {
    super(`Google Calendar error ${status}${reason ? ` (${reason})` : ""}`);
    this.name = "GoogleApiError";
  }
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    return ((await res.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function errorReason(body: Record<string, unknown>): string {
  const e = body["error"];
  if (typeof e === "string") return e;
  if (e && typeof e === "object") {
    const errs = (e as { errors?: { reason?: string }[]; status?: string }).errors;
    return errs?.[0]?.reason ?? (e as { status?: string }).status ?? "";
  }
  return "";
}

// ---------------------------------------------------------------------------------------------
// OAuth

export function buildAuthUrl(opts: {
  state: string;
  redirectUri: string;
  loginHint?: string;
}): string {
  const p = new URLSearchParams({
    client_id: env("GOOGLE_OAUTH_CLIENT_ID"),
    redirect_uri: opts.redirectUri,
    response_type: "code",
    scope: GOOGLE_CALENDAR_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "false",
    state: opts.state,
  });
  if (opts.loginHint) p.set("login_hint", opts.loginHint);
  return `${accountsBase()}/o/oauth2/v2/auth?${p.toString()}`;
}

export type TokenSet = {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date;
  scope: string;
  email: string;
};

/** Reads the email claim of an id_token received directly from Google's token endpoint over TLS. */
export function emailFromIdToken(idToken: unknown): string {
  if (typeof idToken !== "string") return "";
  const part = idToken.split(".")[1];
  if (!part) return "";
  try {
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    const claims = JSON.parse(json) as { email?: unknown };
    return typeof claims.email === "string" ? claims.email.slice(0, 320) : "";
  } catch {
    return "";
  }
}

async function tokenRequest(params: Record<string, string>): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await googleFetch(`${oauthBase()}/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: env("GOOGLE_OAUTH_CLIENT_ID"),
        client_secret: env("GOOGLE_OAUTH_CLIENT_SECRET"),
        ...params,
      }).toString(),
    });
  } catch {
    throw new GoogleApiError(0, "network");
  }
  const body = await readJson(res);
  if (!res.ok) {
    const reason = errorReason(body);
    // invalid_grant: the refresh token was revoked, expired, or the code was already used.
    if (reason === "invalid_grant" || reason === "unauthorized_client") {
      throw new GoogleReconnectError();
    }
    throw new GoogleApiError(res.status, reason);
  }
  return body;
}

/** Exchanges the consent `code` for tokens. */
export async function exchangeCode(code: string, redirectUri: string): Promise<TokenSet> {
  const body = await tokenRequest({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
  });
  const accessToken = typeof body["access_token"] === "string" ? body["access_token"] : "";
  if (!accessToken) throw new GoogleApiError(502, "no_access_token");
  return {
    accessToken,
    refreshToken: typeof body["refresh_token"] === "string" ? body["refresh_token"] : null,
    expiresAt: new Date(Date.now() + Number(body["expires_in"] ?? 3600) * 1000),
    scope: typeof body["scope"] === "string" ? body["scope"] : "",
    email: emailFromIdToken(body["id_token"]),
  };
}

/** True when the granted scopes include both calendar scopes we need. */
export function hasCalendarScopes(scope: string): boolean {
  const s = new Set(scope.split(/\s+/));
  return s.has(CALENDAR_APP_CREATED_SCOPE) && s.has(CALENDAR_EVENTS_READONLY_SCOPE);
}

/** A new access token for a stored refresh token. Throws GoogleReconnectError when revoked. */
export async function refreshAccessToken(
  refreshToken: string,
): Promise<{ accessToken: string; expiresAt: Date }> {
  const body = await tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
  const accessToken = typeof body["access_token"] === "string" ? body["access_token"] : "";
  if (!accessToken) throw new GoogleApiError(502, "no_access_token");
  return {
    accessToken,
    expiresAt: new Date(Date.now() + Number(body["expires_in"] ?? 3600) * 1000),
  };
}

/** Revokes a token with Google (best effort: returns false on failure, never throws). */
export async function revokeToken(token: string): Promise<boolean> {
  try {
    const res = await googleFetch(`${oauthBase()}/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }).toString(),
    });
    // 400 invalid_token: already revoked, which is what we want.
    return res.ok || res.status === 400;
  } catch {
    return false;
  }
}

/** The fields of a stored connection the token logic needs. */
export type StoredTokens = {
  encrypted_refresh_token: string;
  encrypted_access_token: string | null;
  access_token_expires_at: string | null;
};

/**
 * A usable access token: the cached one while it has more than a minute left, else a fresh one
 * from the refresh token (passed to `save`, encrypted, so later calls reuse it).
 */
export async function ensureAccessToken(
  conn: StoredTokens,
  save: (update: {
    encrypted_access_token: string;
    access_token_expires_at: string;
  }) => Promise<void>,
  opts: { force?: boolean; now?: number } = {},
): Promise<string> {
  const now = opts.now ?? Date.now();
  if (!opts.force && conn.encrypted_access_token && conn.access_token_expires_at) {
    if (new Date(conn.access_token_expires_at).getTime() - now > 60_000) {
      try {
        return await decryptSecret(conn.encrypted_access_token);
      } catch {
        // Unreadable cache (e.g. key rotated): fall through to a refresh.
      }
    }
  }
  let refresh: string;
  try {
    refresh = await decryptSecret(conn.encrypted_refresh_token);
  } catch {
    throw new GoogleReconnectError("The saved Google Calendar access can't be read.");
  }
  const fresh = await refreshAccessToken(refresh);
  const update = {
    encrypted_access_token: await encryptSecret(fresh.accessToken),
    access_token_expires_at: fresh.expiresAt.toISOString(),
  };
  conn.encrypted_access_token = update.encrypted_access_token;
  conn.access_token_expires_at = update.access_token_expires_at;
  await save(update);
  return fresh.accessToken;
}

// ---------------------------------------------------------------------------------------------
// Calendar API

/** Calls the Calendar API. Returns the JSON body (empty for 204). Throws GoogleApiError. */
export async function calendarApi(
  accessToken: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await googleFetch(`${apiBase()}/calendar/v3${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : null,
    });
  } catch {
    throw new GoogleApiError(0, "network");
  }
  if (res.status === 204) return {};
  const json = await readJson(res);
  if (!res.ok) throw new GoogleApiError(res.status, errorReason(json));
  return json;
}

const enc = encodeURIComponent;

/** Creates the "LectureLoop classes" calendar; returns its id. */
export async function createLcCalendar(accessToken: string): Promise<string> {
  const cal = await calendarApi(accessToken, "POST", "/calendars", {
    summary: LC_CALENDAR_NAME,
    description:
      "Your class times from LectureLoop. Change them in LectureLoop; edits here are replaced.",
    timeZone: NYU_TIME_ZONE,
  });
  const id = typeof cal["id"] === "string" ? cal["id"] : "";
  if (!id) throw new GoogleApiError(502, "no_calendar_id");
  return id;
}

/** Inserts or replaces one event. Returns its id. */
async function putEvent(
  accessToken: string,
  calendarId: string,
  eventId: string | null,
  body: GoogleEventBody,
): Promise<string> {
  if (eventId) {
    try {
      const ev = await calendarApi(
        accessToken,
        "PUT",
        `/calendars/${enc(calendarId)}/events/${enc(eventId)}`,
        body,
      );
      return typeof ev["id"] === "string" ? ev["id"] : eventId;
    } catch (err) {
      // Deleted in Google by the student: create it again.
      if (!(err instanceof GoogleApiError && (err.status === 404 || err.status === 410))) throw err;
    }
  }
  const ev = await calendarApi(accessToken, "POST", `/calendars/${enc(calendarId)}/events`, body);
  const id = typeof ev["id"] === "string" ? ev["id"] : "";
  if (!id) throw new GoogleApiError(502, "no_event_id");
  return id;
}

async function deleteEvent(accessToken: string, calendarId: string, eventId: string) {
  try {
    await calendarApi(
      accessToken,
      "DELETE",
      `/calendars/${enc(calendarId)}/events/${enc(eventId)}`,
    );
  } catch (err) {
    if (err instanceof GoogleApiError && (err.status === 404 || err.status === 410)) return;
    throw err;
  }
}

/** Primary-calendar events from now to `days` ahead (expanded recurring events, ≤ 1000). */
export async function listPrimaryEvents(
  accessToken: string,
  now = new Date(),
  days = EVENTS_WINDOW_DAYS,
): Promise<SyncedEvent[]> {
  const out: SyncedEvent[] = [];
  let pageToken = "";
  for (let page = 0; page < 4; page++) {
    const q = new URLSearchParams({
      timeMin: now.toISOString(),
      timeMax: new Date(now.getTime() + days * 86400_000).toISOString(),
      singleEvents: "true",
      orderBy: "startTime",
      showDeleted: "false",
      maxResults: "250",
    });
    if (pageToken) q.set("pageToken", pageToken);
    const body = await calendarApi(accessToken, "GET", `/calendars/primary/events?${q}`);
    for (const item of (body["items"] as GoogleEventResource[] | undefined) ?? []) {
      const e = parseGoogleEvent(item);
      if (e) out.push(e);
    }
    pageToken = typeof body["nextPageToken"] === "string" ? body["nextPageToken"] : "";
    if (!pageToken) break;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Database (service role)

type ConnectionRow = {
  user_id: string;
  google_email: string;
  encrypted_refresh_token: string;
  encrypted_access_token: string | null;
  access_token_expires_at: string | null;
  scopes: string;
  lc_calendar_id: string | null;
  status: string;
  last_error: string | null;
  last_synced_at: string | null;
  created_at: string;
};

export type ConnectionStatus = "connected" | "needs_reconnect" | "error";

export type GoogleCalendarStatus = {
  configured: boolean;
  connected: boolean;
  status: ConnectionStatus | null;
  email: string;
  lastSyncedAt: string | null;
  message: string | null;
  /** Classes whose last Google write failed and are waiting for a retry. */
  pendingClassSyncs: number;
};

async function loadConnection(userId: string): Promise<ConnectionRow | null> {
  const { data, error } = await supabaseAdmin
    .from("google_calendar_connections")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(`Could not read the Google Calendar connection: ${error.message}`);
  return (data as ConnectionRow | null) ?? null;
}

async function updateConnection(userId: string, patch: Partial<ConnectionRow>) {
  const { error } = await supabaseAdmin
    .from("google_calendar_connections")
    .update(patch)
    .eq("user_id", userId);
  if (error) console.error("[gcal] could not update connection", error.message);
}

/** Safe status for the signed-in student (no tokens). */
export async function getStatusForUser(userId: string): Promise<GoogleCalendarStatus> {
  const configured = isGoogleCalendarConfigured();
  if (!configured) {
    return {
      configured,
      connected: false,
      status: null,
      email: "",
      lastSyncedAt: null,
      message: null,
      pendingClassSyncs: 0,
    };
  }
  const conn = await loadConnection(userId);
  const pending = conn ? (await pendingClassIds(userId)).length : 0;
  return {
    configured,
    connected: !!conn,
    status: (conn?.status as ConnectionStatus | undefined) ?? null,
    email: conn?.google_email ?? "",
    lastSyncedAt: conn?.last_synced_at ?? null,
    // A successful read doesn't hide a class that still failed to sync.
    message:
      conn?.status && conn.status !== "connected"
        ? conn.last_error
        : pending
          ? CLASS_SYNC_MESSAGE
          : null,
    pendingClassSyncs: pending,
  };
}

/** Stores a new connection (replacing an old one) after consent. */
export async function saveConnection(userId: string, tokens: TokenSet): Promise<void> {
  if (!tokens.refreshToken) throw new GoogleApiError(502, "no_refresh_token");
  const old = await loadConnection(userId);
  const { error } = await supabaseAdmin.from("google_calendar_connections").upsert(
    {
      user_id: userId,
      google_email: tokens.email,
      encrypted_refresh_token: await encryptSecret(tokens.refreshToken),
      encrypted_access_token: await encryptSecret(tokens.accessToken),
      access_token_expires_at: tokens.expiresAt.toISOString(),
      scopes: tokens.scope,
      // Same Google account: keep using its calendar. Another account: start afresh.
      lc_calendar_id:
        old && old.google_email.toLowerCase() === tokens.email.toLowerCase()
          ? old.lc_calendar_id
          : null,
      status: "connected",
      last_error: null,
      last_synced_at: null,
    },
    { onConflict: "user_id" },
  );
  if (error) throw new Error(`Could not save the Google Calendar connection: ${error.message}`);
  if (old && old.google_email.toLowerCase() !== tokens.email.toLowerCase()) {
    await supabaseAdmin.from("class_calendar_events").delete().eq("user_id", userId);
    await supabaseAdmin.from("calendar_events").delete().eq("user_id", userId);
  }
}

const RECONNECT_MESSAGE =
  "Google Calendar access was revoked or has expired. Reconnect to keep syncing.";
const ERROR_MESSAGE = "Couldn't reach Google Calendar. Try again, or reconnect.";

/**
 * Runs `fn` with a valid access token for the student. Retries once with a fresh token on 401.
 * Marks the connection `needs_reconnect` (revoked/expired/missing permission) or `error`
 * (Google failed) and rethrows. Returns null when the student isn't connected.
 */
async function withAccess<T>(
  userId: string,
  fn: (token: string, conn: ConnectionRow) => Promise<T>,
): Promise<T | null> {
  if (!isGoogleCalendarConfigured()) return null;
  const conn = await loadConnection(userId);
  if (!conn) return null;
  const save = (u: { encrypted_access_token: string; access_token_expires_at: string }) =>
    updateConnection(userId, u);
  try {
    let token = await ensureAccessToken(conn, save);
    let result: T;
    try {
      result = await fn(token, conn);
    } catch (err) {
      if (!(err instanceof GoogleApiError && err.status === 401)) throw err;
      token = await ensureAccessToken(conn, save, { force: true });
      result = await fn(token, conn);
    }
    if (conn.status !== "connected") {
      await updateConnection(userId, { status: "connected", last_error: null });
      conn.status = "connected";
    }
    return result;
  } catch (err) {
    const reconnect = isGrantError(err);
    await updateConnection(userId, {
      status: reconnect ? "needs_reconnect" : "error",
      last_error: reconnect ? RECONNECT_MESSAGE : ERROR_MESSAGE,
    });
    throw reconnect && !(err instanceof GoogleReconnectError) ? new GoogleReconnectError() : err;
  }
}

/** Connections whose calendar was checked during this request (one GET per sync run). */
const verifiedCalendars = new WeakSet<ConnectionRow>();

/**
 * The "LectureLoop classes" calendar id, creating it (again) if needed. `recreated` means the old
 * calendar was gone, so its event links were dropped.
 */
async function ensureLcCalendar(
  token: string,
  conn: ConnectionRow,
): Promise<{ id: string; recreated: boolean }> {
  let recreated = false;
  if (conn.lc_calendar_id && verifiedCalendars.has(conn)) {
    return { id: conn.lc_calendar_id, recreated };
  }
  if (conn.lc_calendar_id) {
    try {
      await calendarApi(token, "GET", `/calendars/${enc(conn.lc_calendar_id)}`);
      verifiedCalendars.add(conn);
      return { id: conn.lc_calendar_id, recreated };
    } catch (err) {
      if (!(err instanceof GoogleApiError && (err.status === 404 || err.status === 410))) throw err;
      // Deleted by the student in Google: its event links are gone too.
      await supabaseAdmin.from("class_calendar_events").delete().eq("user_id", conn.user_id);
      recreated = true;
    }
  }
  const id = await createLcCalendar(token);
  conn.lc_calendar_id = id;
  verifiedCalendars.add(conn);
  await updateConnection(conn.user_id, { lc_calendar_id: id });
  return { id, recreated };
}

/** The class as it should appear in Google, or null when it shouldn't (removed / no times). */
async function loadClassForSync(userId: string, classId: string) {
  const [{ data: enrollment }, { data: section }, { data: klass }] = await Promise.all([
    supabaseAdmin
      .from("enrollments")
      .select("class_id")
      .eq("user_id", userId)
      .eq("class_id", classId)
      .maybeSingle(),
    supabaseAdmin
      .from("class_sections")
      .select("meetings, start_date, end_date")
      .eq("user_id", userId)
      .eq("class_id", classId)
      .maybeSingle(),
    supabaseAdmin
      .from("classes")
      .select("id, subject, code, deleted_at")
      .eq("id", classId)
      .maybeSingle(),
  ]);
  if (!enrollment || !section || !klass || klass.deleted_at) return null;
  return {
    classId,
    subject: klass.subject,
    code: klass.code,
    meetings: asMeetings(section.meetings),
    startDate: section.start_date,
    endDate: section.end_date,
  };
}

async function syncClassWithToken(
  token: string,
  conn: ConnectionRow,
  classId: string,
): Promise<"created" | "updated" | "deleted" | "none"> {
  const userId = conn.user_id;
  const klass = await loadClassForSync(userId, classId);
  const wanted = klass ? buildClassEvents(klass, nyToday(new Date()), appUrl()) : [];
  const { data: mapped, error: mapError } = await supabaseAdmin
    .from("class_calendar_events")
    .select("slot, google_event_id")
    .eq("user_id", userId)
    .eq("class_id", classId);
  if (mapError) throw new Error(`Could not read class events: ${mapError.message}`);
  const existing = new Map((mapped ?? []).map((m) => [m.slot, m.google_event_id]));
  if (!wanted.length && !existing.size) return "none";
  const { id: calendarId, recreated } = await ensureLcCalendar(token, conn);
  if (recreated) existing.clear();

  // Changed times update the existing event(s) in place; only a change in the number of time
  // slots creates or deletes events.
  const plan = pairSlots(
    [...existing.keys()],
    wanted.map((w) => w.slot),
  );
  const bodyFor = new Map(wanted.map((w) => [w.slot, w.body]));
  const final = new Map<string, string>();
  let created = false;
  for (const { from, to } of plan.update) {
    const id = await putEvent(token, calendarId, existing.get(from)!, bodyFor.get(to)!);
    final.set(to, id);
  }
  for (const slot of plan.create) {
    final.set(slot, await putEvent(token, calendarId, null, bodyFor.get(slot)!));
    created = true;
  }
  for (const slot of plan.remove) await deleteEvent(token, calendarId, existing.get(slot)!);

  // Store the final slot → event links, then drop links to slots no longer used.
  if (final.size) {
    const { error } = await supabaseAdmin.from("class_calendar_events").upsert(
      [...final].map(([slot, google_event_id]) => ({
        user_id: userId,
        class_id: classId,
        slot,
        google_event_id,
      })),
      { onConflict: "user_id,class_id,slot" },
    );
    if (error) throw new Error(`Could not save class events: ${error.message}`);
  }
  const stale = [...existing.keys()].filter((slot) => !final.has(slot));
  if (stale.length) {
    await supabaseAdmin
      .from("class_calendar_events")
      .delete()
      .eq("user_id", userId)
      .eq("class_id", classId)
      .in("slot", stale);
  }
  if (!wanted.length) return "deleted";
  return created && !plan.update.length ? "created" : "updated";
}

/** True for errors that mean the whole grant is unusable (not just this one class). */
function isGrantError(err: unknown): boolean {
  return (
    err instanceof GoogleReconnectError ||
    (err instanceof GoogleApiError &&
      (err.status === 401 ||
        (err.status === 403 && /insufficient|forbidden|scope/i.test(err.reason))))
  );
}

const CLASS_SYNC_MESSAGE = "Some classes couldn't sync to Google Calendar.";

/** Marks a class as needing a retry (its last Google write failed). */
async function markPending(userId: string, classId: string, err: unknown) {
  const { data } = await supabaseAdmin
    .from("class_calendar_pending")
    .select("attempts")
    .eq("user_id", userId)
    .eq("class_id", classId)
    .maybeSingle();
  const { error } = await supabaseAdmin.from("class_calendar_pending").upsert(
    {
      user_id: userId,
      class_id: classId,
      attempts: (data?.attempts ?? 0) + 1,
      last_error: err instanceof Error ? err.message.slice(0, 500) : "error",
      failed_at: new Date().toISOString(),
    },
    { onConflict: "user_id,class_id" },
  );
  if (error) console.error("[gcal] could not mark class for retry", error.message);
}

async function clearPending(userId: string, classId: string) {
  await supabaseAdmin
    .from("class_calendar_pending")
    .delete()
    .eq("user_id", userId)
    .eq("class_id", classId);
}

async function pendingClassIds(userId: string): Promise<string[]> {
  const { data } = await supabaseAdmin
    .from("class_calendar_pending")
    .select("class_id")
    .eq("user_id", userId);
  return (data ?? []).map((r) => r.class_id);
}

/**
 * Syncs each class, recording failures as pending (retried later) and clearing pending on
 * success. A grant error (revoked / expired / no permission) stops and is rethrown, after
 * marking the remaining classes pending.
 */
async function syncClassesWithToken(
  token: string,
  conn: ConnectionRow,
  classIds: string[],
): Promise<{ synced: number; failed: number }> {
  let synced = 0;
  let failed = 0;
  for (let i = 0; i < classIds.length; i++) {
    const id = classIds[i]!;
    try {
      if ((await syncClassWithToken(token, conn, id)) !== "none") synced++;
      await clearPending(conn.user_id, id);
    } catch (err) {
      if (err instanceof GoogleApiError && err.status === 401) throw err; // withAccess retries
      if (isGrantError(err)) {
        for (const rest of classIds.slice(i)) await markPending(conn.user_id, rest, err);
        throw err;
      }
      failed++;
      await markPending(conn.user_id, id, err);
      console.warn("[gcal] class sync failed", err instanceof Error ? err.name : "error");
    }
  }
  return { synced, failed };
}

/**
 * Creates, updates or deletes the Google event(s) of one class for the student to match its
 * saved times. Null when not connected. On failure the class is marked pending (retried by the
 * automatic refresh) and the error is rethrown.
 */
export async function syncClassForUser(userId: string, classId: string) {
  try {
    const result = await withAccess(userId, async (token, conn) => {
      const r = await syncClassWithToken(token, conn, classId);
      await clearPending(userId, classId);
      return r;
    });
    return result;
  } catch (err) {
    await markPending(userId, classId, err);
    throw err;
  }
}

/** Retries the student's pending class syncs. Null when not connected. */
export async function retryPendingClassSyncs(userId: string) {
  const ids = await pendingClassIds(userId);
  if (!ids.length) return { synced: 0, failed: 0 };
  return withAccess(userId, (token, conn) => syncClassesWithToken(token, conn, ids));
}

/**
 * Syncs every class of the student (and removes events of classes no longer theirs), including
 * pending retries. Per-class failures are recorded as pending, not thrown.
 */
export async function syncAllClassesForUser(
  userId: string,
): Promise<{ synced: number; failed: number } | null> {
  return withAccess(userId, async (token, conn) => {
    const [{ data: sections }, { data: mapped }, pending] = await Promise.all([
      supabaseAdmin.from("class_sections").select("class_id").eq("user_id", userId),
      supabaseAdmin.from("class_calendar_events").select("class_id").eq("user_id", userId),
      pendingClassIds(userId),
    ]);
    const ids = new Set([
      ...(sections ?? []).map((s) => s.class_id),
      ...(mapped ?? []).map((m) => m.class_id),
      ...pending,
    ]);
    return syncClassesWithToken(token, conn, [...ids]);
  });
}

/** Replaces the student's stored events with `events`. */
async function storeEvents(userId: string, events: SyncedEvent[]) {
  const now = new Date().toISOString();
  if (events.length) {
    const { error } = await supabaseAdmin.from("calendar_events").upsert(
      events.map((e) => ({
        user_id: userId,
        google_event_id: e.googleEventId,
        title: e.title,
        starts_at: e.startsAt,
        ends_at: e.endsAt,
        all_day: e.allDay,
        location: e.location,
        html_link: e.htmlLink,
        updated_at: now,
      })),
      { onConflict: "user_id,google_event_id" },
    );
    if (error) throw new Error(`Could not save Google events: ${error.message}`);
  }
  // Everything not seen this time (deleted, cancelled, past) goes.
  let del = supabaseAdmin.from("calendar_events").delete().eq("user_id", userId);
  if (events.length) del = del.lt("updated_at", now);
  const { error } = await del;
  if (error) throw new Error(`Could not clear old Google events: ${error.message}`);
}

export type RefreshResult =
  | { status: "not_connected" }
  | { status: "fresh"; lastSyncedAt: string | null }
  | { status: "refreshed"; count: number; lastSyncedAt: string };

/**
 * Retries the student's pending class syncs (classes whose last Google write failed), then
 * copies their primary-calendar events for the next 14 days into `calendar_events`, unless
 * nothing is pending and events were refreshed less than `maxAgeMs` ago (pass 0 to force). Server-side, callable
 * by the reminders scheduler. Throws GoogleReconnectError / GoogleApiError on Google failures
 * (and marks the connection), so callers should catch.
 */
export async function refreshGoogleEventsForUser(
  userId: string,
  opts: { maxAgeMs?: number } = {},
): Promise<RefreshResult> {
  const maxAge = opts.maxAgeMs ?? AUTO_REFRESH_MS;
  if (!isGoogleCalendarConfigured()) return { status: "not_connected" };
  const peek = await loadConnection(userId);
  if (!peek) return { status: "not_connected" };
  const pending = await pendingClassIds(userId);
  if (
    !pending.length &&
    maxAge > 0 &&
    peek.status === "connected" &&
    peek.last_synced_at &&
    Date.now() - new Date(peek.last_synced_at).getTime() < maxAge
  ) {
    return { status: "fresh", lastSyncedAt: peek.last_synced_at };
  }
  const result = await withAccess(userId, async (token, conn) => {
    // Classes whose Google write failed earlier are retried first.
    if (pending.length) await syncClassesWithToken(token, conn, pending);
    const events = await listPrimaryEvents(token);
    await storeEvents(userId, events);
    const lastSyncedAt = new Date().toISOString();
    await updateConnection(userId, { last_synced_at: lastSyncedAt });
    return { status: "refreshed" as const, count: events.length, lastSyncedAt };
  });
  return result ?? { status: "not_connected" };
}

/**
 * Refreshes every connected student whose events are older than `maxAgeMs` (oldest first, at
 * most `limit`). For the scheduler; never throws per student.
 */
export async function refreshStaleConnections(
  opts: { maxAgeMs?: number; limit?: number } = {},
): Promise<{ checked: number; refreshed: number; failed: number }> {
  const maxAge = opts.maxAgeMs ?? 10 * 60 * 1000;
  if (!isGoogleCalendarConfigured()) return { checked: 0, refreshed: 0, failed: 0 };
  const cutoff = new Date(Date.now() - maxAge).toISOString();
  const { data, error } = await supabaseAdmin
    .from("google_calendar_connections")
    .select("user_id")
    .in("status", ["connected", "error"])
    .or(`last_synced_at.is.null,last_synced_at.lt.${cutoff}`)
    .order("last_synced_at", { ascending: true, nullsFirst: true })
    .limit(opts.limit ?? 50);
  if (error) throw new Error(`Could not list Google connections: ${error.message}`);
  // Students with class syncs waiting for a retry are refreshed even when their events are fresh.
  const { data: pending } = await supabaseAdmin
    .from("class_calendar_pending")
    .select("user_id")
    .order("failed_at", { ascending: true })
    .limit(opts.limit ?? 50);
  const pendingIds = [...new Set((pending ?? []).map((r) => r.user_id))];
  const { data: retryable } = pendingIds.length
    ? await supabaseAdmin
        .from("google_calendar_connections")
        .select("user_id")
        .in("user_id", pendingIds)
        .in("status", ["connected", "error"])
    : { data: [] };
  const userIds = [...new Set([...(data ?? []), ...(retryable ?? [])].map((r) => r.user_id))];
  let refreshed = 0;
  let failed = 0;
  for (const userId of userIds) {
    try {
      const r = await refreshGoogleEventsForUser(userId, { maxAgeMs: maxAge });
      if (r.status === "refreshed") refreshed++;
    } catch (err) {
      failed++;
      console.warn("[gcal] scheduled refresh failed", err instanceof Error ? err.name : "error");
    }
  }
  return { checked: userIds.length, refreshed, failed };
}

/** The student's stored Google events (for the home page). */
export async function listStoredEvents(userId: string): Promise<SyncedEvent[]> {
  const { data, error } = await supabaseAdmin
    .from("calendar_events")
    .select("google_event_id, title, starts_at, ends_at, all_day, location, html_link")
    .eq("user_id", userId)
    .gte("starts_at", new Date(Date.now() - 2 * 86400_000).toISOString())
    .order("starts_at", { ascending: true })
    .limit(500);
  if (error) throw new Error(`Could not read Google events: ${error.message}`);
  return (data ?? []).map((r) => ({
    googleEventId: r.google_event_id,
    title: r.title,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    allDay: r.all_day,
    location: r.location,
    htmlLink: r.html_link,
  }));
}

/**
 * Disconnects: optionally deletes the "LectureLoop classes" calendar, revokes the grant with
 * Google, and deletes the stored tokens, class-event links and synced events. Local data is
 * always removed, even when Google can't be reached.
 */
export async function disconnectUser(
  userId: string,
  opts: { deleteCalendar: boolean },
): Promise<{ revoked: boolean; calendarDeleted: boolean }> {
  const conn = await loadConnection(userId);
  let revoked = false;
  let calendarDeleted = false;
  if (conn) {
    if (opts.deleteCalendar && conn.lc_calendar_id) {
      try {
        const token = await ensureAccessToken(conn, async () => {});
        await calendarApi(token, "DELETE", `/calendars/${enc(conn.lc_calendar_id)}`);
        calendarDeleted = true;
      } catch (err) {
        if (err instanceof GoogleApiError && (err.status === 404 || err.status === 410)) {
          calendarDeleted = true;
        } else {
          console.warn(
            "[gcal] could not delete the calendar",
            err instanceof Error ? err.name : "",
          );
        }
      }
    }
    try {
      revoked = await revokeToken(await decryptSecret(conn.encrypted_refresh_token));
    } catch {
      revoked = false;
    }
  }
  await supabaseAdmin.from("class_calendar_events").delete().eq("user_id", userId);
  await supabaseAdmin.from("class_calendar_pending").delete().eq("user_id", userId);
  await supabaseAdmin.from("calendar_events").delete().eq("user_id", userId);
  const { error } = await supabaseAdmin
    .from("google_calendar_connections")
    .delete()
    .eq("user_id", userId);
  if (error) throw new Error(`Could not remove the Google Calendar connection: ${error.message}`);
  return { revoked, calendarDeleted };
}
