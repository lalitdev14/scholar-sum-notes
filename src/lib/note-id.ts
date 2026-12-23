/**
 * The id a class's note is created with. The same student and class always give the same id, so
 * two first saves (a retry, or two tabs) can never make two notes.
 */
export async function noteIdFor(userId: string, classId: string): Promise<string> {
  const data = new TextEncoder().encode(`lectureloop-note:${userId}:${classId}`);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data)).slice(0, 16);
  hash[6] = (hash[6]! & 0x0f) | 0x50;
  hash[8] = (hash[8]! & 0x3f) | 0x80;
  const hex = [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}
