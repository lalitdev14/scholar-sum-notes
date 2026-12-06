/**
 * A request for an app file (/assets/*) only reaches the server when that file doesn't exist
 * (the host serves existing ones itself). Answer a short "not found" the browser must not keep,
 * so a file that goes live a moment later loads on the next try
 * (REQ-2026-12-06-retry-app-files-that-load-as-not-found).
 */
export function missingAssetResponse(request: Request): Response | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  if (!new URL(request.url).pathname.startsWith("/assets/")) return null;
  return new Response("Not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}
