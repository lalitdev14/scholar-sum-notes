import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { base64UrlEncode, decryptSecret, encryptSecret } from "./crypto.server";
import {
  GoogleApiError,
  GoogleReconnectError,
  buildAuthUrl,
  calendarApi,
  emailFromIdToken,
  ensureAccessToken,
  exchangeCode,
  hasCalendarScopes,
  listPrimaryEvents,
  redirectUriFor,
  refreshAccessToken,
  revokeToken,
  setGoogleHttpFetch,
} from "./google-calendar.server";

type Call = { url: string; init: RequestInit };
let calls: Call[] = [];
function mock(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  calls = [];
  setGoogleHttpFetch(async (url, init) => {
    calls.push({ url, init });
    return handler(url, init);
  });
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeAll(() => {
  process.env["TOKEN_ENCRYPTION_KEY"] = base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
  process.env["GOOGLE_OAUTH_CLIENT_ID"] = "client-id";
  process.env["GOOGLE_OAUTH_CLIENT_SECRET"] = "client-secret";
  process.env["GOOGLE_OAUTH_BASE_URL"] = "http://mock-oauth";
  process.env["GOOGLE_API_BASE_URL"] = "http://mock-api/";
  delete process.env["GOOGLE_OAUTH_REDIRECT_URI"];
});
afterEach(() => setGoogleHttpFetch(null));

describe("config", () => {
  test("redirect URI comes from allowed origins only", () => {
    expect(redirectUriFor("https://lectureloop.org")).toBe(
      "https://lectureloop.org/api/google/calendar/callback",
    );
    expect(redirectUriFor("https://www.lectureloop.org")).toBe(
      "https://www.lectureloop.org/api/google/calendar/callback",
    );
    expect(redirectUriFor("https://lectureloop-preprod.vercel.app")).toBe(
      "https://lectureloop-preprod.vercel.app/api/google/calendar/callback",
    );
    expect(redirectUriFor("http://localhost:8098")).toBe(
      "http://localhost:8098/api/google/calendar/callback",
    );
    expect(redirectUriFor("https://evil.example")).toBeNull();
    process.env["GOOGLE_OAUTH_REDIRECT_URI"] = "https://fixed/cb";
    expect(redirectUriFor("https://evil.example")).toBe("https://fixed/cb");
    delete process.env["GOOGLE_OAUTH_REDIRECT_URI"];
  });
  test("consent URL asks for offline access, consent and the minimal scopes", () => {
    const u = new URL(buildAuthUrl({ state: "s", redirectUri: "https://lectureloop.org/cb" }));
    expect(u.origin + u.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(u.searchParams.get("prompt")).toBe("consent");
    expect(u.searchParams.get("state")).toBe("s");
    expect(u.searchParams.get("scope")).toBe(
      "openid email https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/calendar.events.readonly",
    );
  });
  test("scope check", () => {
    expect(
      hasCalendarScopes(
        "openid https://www.googleapis.com/auth/calendar.events.readonly https://www.googleapis.com/auth/calendar.app.created",
      ),
    ).toBe(true);
    expect(hasCalendarScopes("openid email")).toBe(false);
  });
});

describe("OAuth token calls (mocked Google)", () => {
  test("code exchange returns tokens and the email from the id_token", async () => {
    const idToken = `x.${base64UrlEncode(new TextEncoder().encode(JSON.stringify({ email: "s@nyu.edu" })))}.y`;
    mock(() =>
      json({
        access_token: "at",
        refresh_token: "rt",
        expires_in: 3600,
        scope: "a b",
        id_token: idToken,
      }),
    );
    const t = await exchangeCode("the-code", "https://lectureloop.org/cb");
    expect(t).toMatchObject({
      accessToken: "at",
      refreshToken: "rt",
      scope: "a b",
      email: "s@nyu.edu",
    });
    expect(calls[0]!.url).toBe("http://mock-oauth/token");
    const body = new URLSearchParams(String(calls[0]!.init.body));
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("code")).toBe("the-code");
    expect(body.get("client_secret")).toBe("client-secret");
    expect(emailFromIdToken("nope")).toBe("");
  });

  test("refresh: success, revoked (invalid_grant) and server error", async () => {
    mock(() => json({ access_token: "new", expires_in: 100 }));
    expect((await refreshAccessToken("rt")).accessToken).toBe("new");
    mock(() => json({ error: "invalid_grant" }, 400));
    await expect(refreshAccessToken("rt")).rejects.toBeInstanceOf(GoogleReconnectError);
    mock(() => json({ error: "server_error" }, 500));
    await expect(refreshAccessToken("rt")).rejects.toBeInstanceOf(GoogleApiError);
    mock(() => {
      throw new Error("offline");
    });
    await expect(refreshAccessToken("rt")).rejects.toMatchObject({ status: 0 });
  });

  test("ensureAccessToken uses the cached token while valid, else refreshes and saves it", async () => {
    const now = Date.now();
    const conn = {
      encrypted_refresh_token: await encryptSecret("rt"),
      encrypted_access_token: await encryptSecret("cached"),
      access_token_expires_at: new Date(now + 30 * 60_000).toISOString(),
    };
    const saved: unknown[] = [];
    mock(() => json({ access_token: "fresh", expires_in: 3600 }));
    expect(await ensureAccessToken(conn, async (u) => void saved.push(u), { now })).toBe("cached");
    expect(calls).toHaveLength(0);

    // Expiring within a minute → refresh.
    conn.access_token_expires_at = new Date(now + 30_000).toISOString();
    expect(await ensureAccessToken(conn, async (u) => void saved.push(u), { now })).toBe("fresh");
    expect(calls).toHaveLength(1);
    expect(new URLSearchParams(String(calls[0]!.init.body)).get("refresh_token")).toBe("rt");
    expect(saved).toHaveLength(1);
    const u = saved[0] as { encrypted_access_token: string };
    expect(u.encrypted_access_token).not.toContain("fresh");
    expect(await decryptSecret(u.encrypted_access_token)).toBe("fresh");

    // force → refresh even when cached.
    mock(() => json({ access_token: "forced", expires_in: 3600 }));
    expect(await ensureAccessToken(conn, async () => {}, { force: true })).toBe("forced");
  });

  test("ensureAccessToken: revoked refresh token → GoogleReconnectError", async () => {
    mock(() => json({ error: "invalid_grant", error_description: "Token has been revoked." }, 400));
    const conn = {
      encrypted_refresh_token: await encryptSecret("rt"),
      encrypted_access_token: null,
      access_token_expires_at: null,
    };
    await expect(ensureAccessToken(conn, async () => {})).rejects.toBeInstanceOf(
      GoogleReconnectError,
    );
  });

  test("revoke posts the token and never throws", async () => {
    mock(() => new Response("", { status: 200 }));
    expect(await revokeToken("rt")).toBe(true);
    expect(calls[0]!.url).toBe("http://mock-oauth/revoke");
    mock(() => {
      throw new Error("down");
    });
    expect(await revokeToken("rt")).toBe(false);
  });
});

describe("Calendar API (mocked Google)", () => {
  test("sends the bearer token and maps errors", async () => {
    mock(() =>
      json({ error: { code: 403, errors: [{ reason: "insufficientPermissions" }] } }, 403),
    );
    await expect(calendarApi("at", "GET", "/calendars/x")).rejects.toMatchObject({
      status: 403,
      reason: "insufficientPermissions",
    });
    expect(calls[0]!.url).toBe("http://mock-api/calendar/v3/calendars/x");
    expect((calls[0]!.init.headers as Record<string, string>)["Authorization"]).toBe("Bearer at");
  });

  test("lists primary events for 14 days across pages, skipping cancelled/own events", async () => {
    const now = new Date("2026-11-30T17:00:00Z");
    mock((url) => {
      const u = new URL(url);
      if (!u.searchParams.get("pageToken")) {
        return json({
          items: [
            {
              id: "a",
              summary: "A",
              start: { dateTime: "2026-12-01T10:00:00Z" },
              end: { dateTime: "2026-12-01T11:00:00Z" },
            },
            { id: "b", status: "cancelled", start: { dateTime: "2026-12-01T10:00:00Z" } },
          ],
          nextPageToken: "p2",
        });
      }
      return json({
        items: [
          { id: "c", summary: "Day", start: { date: "2026-12-02" }, end: { date: "2026-12-03" } },
          {
            id: "d",
            start: { dateTime: "2026-12-02T10:00:00Z" },
            extendedProperties: { private: { lectureloop: "class" } },
          },
        ],
      });
    });
    const events = await listPrimaryEvents("at", now);
    expect(events.map((e) => e.googleEventId)).toEqual(["a", "c"]);
    const first = new URL(calls[0]!.url);
    expect(first.pathname).toBe("/calendar/v3/calendars/primary/events");
    expect(first.searchParams.get("singleEvents")).toBe("true");
    expect(first.searchParams.get("timeMin")).toBe("2026-11-30T17:00:00.000Z");
    expect(first.searchParams.get("timeMax")).toBe("2026-12-14T17:00:00.000Z");
    expect(calls).toHaveLength(2);
  });
});
