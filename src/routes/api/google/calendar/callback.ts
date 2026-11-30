import { createFileRoute } from "@tanstack/react-router";

/**
 * Google OAuth redirect target for "Connect Google Calendar"
 * (REQ-2026-11-30-google-calendar-two-way-sync). Checks the signed `state` and the CSRF cookie,
 * exchanges the code, stores the tokens encrypted, runs a first sync, then sends the student
 * back to the home page with `?gcal=<outcome>`:
 * connected | denied | expired | scopes | error | unavailable.
 */
export const Route = createFileRoute("/api/google/calendar/callback")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async ({ request }) => {
        const gc = await import("@/lib/google-calendar.server");
        const { verifyState, safeEqual } = await import("@/lib/crypto.server");
        const url = new URL(request.url);
        const back = (outcome: string) =>
          new Response(null, {
            status: 302,
            headers: {
              Location: `/?gcal=${outcome}#coming-up`,
              "Cache-Control": "no-store",
              // The CSRF cookie is single use.
              "Set-Cookie": `${gc.STATE_COOKIE}=; Path=/api/google/calendar; Max-Age=0; HttpOnly; SameSite=Lax`,
            },
          });

        if (!gc.isGoogleCalendarConfigured()) return back("unavailable");
        const error = url.searchParams.get("error");
        if (error) return back(error === "access_denied" ? "denied" : "error");
        const code = url.searchParams.get("code");
        const rawState = url.searchParams.get("state");
        if (!code || !rawState) return back("error");

        const state = await verifyState<{ u: string; n: string; r: string }>(rawState);
        const cookieNonce = (request.headers.get("cookie") ?? "")
          .split(";")
          .map((c) => c.trim())
          .find((c) => c.startsWith(`${gc.STATE_COOKIE}=`))
          ?.slice(gc.STATE_COOKIE.length + 1);
        if (
          !state ||
          typeof state.u !== "string" ||
          typeof state.n !== "string" ||
          typeof state.r !== "string" ||
          !cookieNonce ||
          !safeEqual(cookieNonce, state.n)
        ) {
          return back("expired");
        }

        let tokens;
        try {
          tokens = await gc.exchangeCode(code, state.r);
        } catch (err) {
          console.warn("[gcal] code exchange failed", err instanceof Error ? err.name : "error");
          return back("error");
        }
        if (!gc.hasCalendarScopes(tokens.scope) || !tokens.refreshToken) {
          // Calendar boxes unticked on Google's screen (or no offline access): store nothing.
          await gc.revokeToken(tokens.refreshToken ?? tokens.accessToken);
          return back(tokens.refreshToken ? "scopes" : "error");
        }
        try {
          await gc.saveConnection(state.u, tokens);
        } catch (err) {
          console.error(
            "[gcal] could not store connection",
            err instanceof Error ? err.message : "",
          );
          await gc.revokeToken(tokens.refreshToken);
          return back("error");
        }
        // First sync (best effort: the home page and "Refresh" retry anything that fails).
        try {
          await gc.syncAllClassesForUser(state.u);
          await gc.refreshGoogleEventsForUser(state.u, { maxAgeMs: 0 });
        } catch (err) {
          console.warn("[gcal] first sync failed", err instanceof Error ? err.name : "error");
        }
        return back("connected");
      },
    },
  },
});
