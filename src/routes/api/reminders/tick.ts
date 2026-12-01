import { createFileRoute } from "@tanstack/react-router";

/**
 * Push reminders scheduler (REQ-2026-11-30-class-and-meeting-push-reminders). Called about once
 * a minute by Supabase pg_cron + pg_net (see DEPLOYMENT.md §3d):
 * `POST /api/reminders/tick` with `Authorization: Bearer <REMINDERS_CRON_SECRET>`.
 * Sends the class/meeting reminders due now (each once) and returns counts.
 *
 * Only with REMINDERS_TEST_MODE=1 (never in production) the JSON body may fake the clock,
 * `{ "now": "2026-11-30T14:15:00Z" }`, and skip the Google refresh, `{ "refreshGoogle": false }`.
 */
export const Route = createFileRoute("/api/reminders/tick")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: () =>
        new Response(JSON.stringify({ error: "Method not allowed" }), {
          status: 405,
          headers: { "Content-Type": "application/json", Allow: "POST" },
        }),
      POST: async ({ request }) => {
        const { safeEqual } = await import("@/lib/crypto.server");
        const json = (body: unknown, status = 200) =>
          new Response(JSON.stringify(body), {
            status,
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          });
        const secret = process.env["REMINDERS_CRON_SECRET"]?.trim() ?? "";
        if (!secret) return json({ error: "Reminders secret not configured" }, 503);
        const auth = request.headers.get("authorization") ?? "";
        if (!auth.startsWith("Bearer ") || !safeEqual(auth.slice(7).trim(), secret)) {
          return json({ error: "Unauthorized" }, 401);
        }
        const { isRemindersTestMode } = await import("@/lib/push.server");
        let now: Date | undefined;
        let refreshGoogle = true;
        if (isRemindersTestMode()) {
          let body: { now?: unknown; refreshGoogle?: unknown } = {};
          try {
            const text = await request.text();
            body = text ? JSON.parse(text) : {};
          } catch {
            return json({ error: "Invalid JSON" }, 400);
          }
          if (typeof body.now === "string") {
            now = new Date(body.now);
            if (Number.isNaN(now.getTime())) return json({ error: "Invalid now" }, 400);
          }
          if (body.refreshGoogle === false) refreshGoogle = false;
        }
        const { runReminderTick } = await import("@/lib/reminders.server");
        try {
          return json(await runReminderTick({ now, refreshGoogle }));
        } catch (err) {
          console.error("[reminders] tick failed", err instanceof Error ? err.message : "error");
          return json({ error: "Tick failed" }, 500);
        }
      },
    },
  },
});
