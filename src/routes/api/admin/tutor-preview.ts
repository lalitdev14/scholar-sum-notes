import { createFileRoute } from "@tanstack/react-router";

/**
 * Admin tutor preview (REQ-2026-12-22-tutor-settings-in-admin-panel).
 *
 * `POST /api/admin/tutor-preview` with `Authorization: Bearer <admin access token>` and
 * `{ classId, level, question }` → the answer as streamed `text/plain` (counted toward the
 * admin's own tutor usage), or `{ code, error }` JSON. Admins only (the admin gate). Logic:
 * `handleTutorPreview` in `src/lib/tutor.server.ts`.
 */
export const Route = createFileRoute("/api/admin/tutor-preview")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleTutorPreview } = await import("@/lib/tutor.server");
        return handleTutorPreview(request);
      },
    },
  },
});
