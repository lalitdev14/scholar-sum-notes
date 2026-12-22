import { createFileRoute } from "@tanstack/react-router";

/**
 * Concept tutor (REQ-2026-12-22-subject-concept-tutor-chatbot).
 *
 * `GET  /api/tutor/chat` → `{ configured, plan?, limit?, remaining? }` for the signed-in student.
 * `POST /api/tutor/chat` with `Authorization: Bearer <Supabase access token>` and
 * `{ classId, level, useNotes, messages }` → the answer as a streamed `text/plain` body, or
 * `{ code, error }` JSON (401 / 400 / 413 / 429 / 503 / 5xx). Logic: `src/lib/tutor.server.ts`.
 */
export const Route = createFileRoute("/api/tutor/chat")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handleTutorStatus } = await import("@/lib/tutor.server");
        return handleTutorStatus(request);
      },
      POST: async ({ request }) => {
        const { handleTutorChat } = await import("@/lib/tutor.server");
        return handleTutorChat(request);
      },
    },
  },
});
