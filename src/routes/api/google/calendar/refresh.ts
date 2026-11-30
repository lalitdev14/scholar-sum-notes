import { createFileRoute } from "@tanstack/react-router";

/**
 * Server-side refresh of synced Google events, for a scheduler (e.g. the push reminders tick or
 * Supabase pg_cron). `POST` with `Authorization: Bearer <CALENDAR_REFRESH_SECRET>` (falls back to
 * REMINDERS_CRON_SECRET). Body (optional JSON): `{ "userId": "<uuid>" }` to refresh one student
 * now; otherwise every connected student whose events are older than `maxAgeMinutes` (default 10).
 */
export const Route = createFileRoute("/api/google/calendar/refresh")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { safeEqual } = await import("@/lib/crypto.server");
        const json = (body: unknown, status = 200) =>
          new Response(JSON.stringify(body), {
            status,
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          });
        const secret =
          process.env["CALENDAR_REFRESH_SECRET"]?.trim() ||
          process.env["REMINDERS_CRON_SECRET"]?.trim() ||
          "";
        if (!secret) return json({ error: "Refresh secret not configured" }, 503);
        const auth = request.headers.get("authorization") ?? "";
        if (!auth.startsWith("Bearer ") || !safeEqual(auth.slice(7).trim(), secret)) {
          return json({ error: "Unauthorized" }, 401);
        }
        let body: { userId?: unknown; maxAgeMinutes?: unknown } = {};
        try {
          const text = await request.text();
          body = text ? JSON.parse(text) : {};
        } catch {
          return json({ error: "Invalid JSON" }, 400);
        }
        const gc = await import("@/lib/google-calendar.server");
        if (typeof body.userId === "string") {
          if (!/^[0-9a-f-]{36}$/i.test(body.userId)) return json({ error: "Invalid userId" }, 400);
          try {
            const r = await gc.refreshGoogleEventsForUser(body.userId, { maxAgeMs: 0 });
            return json(r);
          } catch (err) {
            return json(
              { status: "failed", error: err instanceof Error ? err.name : "error" },
              502,
            );
          }
        }
        const minutes = Number(body.maxAgeMinutes ?? 10);
        const maxAgeMs = Number.isFinite(minutes) && minutes >= 0 ? minutes * 60_000 : 600_000;
        return json(await gc.refreshStaleConnections({ maxAgeMs }));
      },
    },
  },
});
