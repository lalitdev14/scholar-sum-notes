/**
 * SHA-256 of slide files, for the exact duplicate check of shared class slides. Uses Web Crypto,
 * which both browsers and the server runtime have, so the browser's claim and the server's
 * re-check are computed the same way. No imports.
 */

export type Bytes = ArrayBuffer | Uint8Array | Blob;

async function toBuffer(data: Bytes): Promise<ArrayBuffer> {
  if (data instanceof Uint8Array)
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  if (data instanceof ArrayBuffer) return data;
  return data.arrayBuffer();
}

/** Lower-case hex SHA-256 of the bytes. */
export async function sha256Hex(data: Bytes): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await toBuffer(data));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** True for a 64-character lower-case hex string. */
export function isSha256Hex(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/** True when the bytes hash to the claimed SHA-256 (a malformed claim never matches). */
export async function verifyClaimedHash(data: Bytes, claimed: string): Promise<boolean> {
  if (!isSha256Hex(claimed)) return false;
  return (await sha256Hex(data)) === claimed;
}
