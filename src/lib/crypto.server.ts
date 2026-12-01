/**
 * Server-only secrets helpers (Web Crypto, works in Node, Bun and edge runtimes):
 *
 * - `encryptSecret` / `decryptSecret`: AES-256-GCM for tokens stored in the database
 *   (format "v1.<iv>.<ciphertext+tag>", base64url). The key is the 32-byte base64 value of
 *   the server env var TOKEN_ENCRYPTION_KEY (generate with `openssl rand -base64 32`).
 * - `signState` / `verifyState`: HMAC-SHA256 signed, expiring payloads (OAuth `state`), keyed
 *   from the same secret with a separate label so the two uses never share a key.
 *
 * Never log plaintext secrets or the key.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

export class MissingEncryptionKeyError extends Error {
  constructor() {
    super("TOKEN_ENCRYPTION_KEY is not set (32 random bytes, base64).");
    this.name = "MissingEncryptionKeyError";
  }
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(s: string): Uint8Array {
  const norm = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(norm + "=".repeat((4 - (norm.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Decodes a 32-byte key given as base64 (standard or url-safe). Throws if it isn't 32 bytes. */
export function parseKey(raw: string | undefined | null): Uint8Array {
  const v = raw?.trim();
  if (!v) throw new MissingEncryptionKeyError();
  let bytes: Uint8Array;
  try {
    bytes = base64UrlDecode(v);
  } catch {
    throw new Error("TOKEN_ENCRYPTION_KEY must be base64 (openssl rand -base64 32).");
  }
  if (bytes.length !== 32) {
    throw new Error("TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  }
  return bytes;
}

/** The key from TOKEN_ENCRYPTION_KEY. */
export function envKey(): Uint8Array {
  return parseKey(process.env["TOKEN_ENCRYPTION_KEY"]);
}

export function hasEncryptionKey(): boolean {
  try {
    envKey();
    return true;
  } catch {
    return false;
  }
}

const buf = (u: Uint8Array): ArrayBuffer =>
  u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

async function aesKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", buf(raw), { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

/** Encrypts `plain` with AES-256-GCM (random 96-bit IV). */
export async function encryptSecret(plain: string, key: Uint8Array = envKey()): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: buf(iv) },
    await aesKey(key),
    buf(enc.encode(plain)),
  );
  return `v1.${base64UrlEncode(iv)}.${base64UrlEncode(new Uint8Array(ct))}`;
}

/** Decrypts a value from `encryptSecret`. Throws on a wrong key or tampered data. */
export async function decryptSecret(value: string, key: Uint8Array = envKey()): Promise<string> {
  const [v, iv, ct] = value.split(".");
  if (v !== "v1" || !iv || !ct) throw new Error("Unrecognised encrypted value");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: buf(base64UrlDecode(iv)) },
    await aesKey(key),
    buf(base64UrlDecode(ct)),
  );
  return dec.decode(plain);
}

async function hmacKey(key: Uint8Array): Promise<CryptoKey> {
  // Derive a separate signing key: HMAC(key, label).
  const base = await crypto.subtle.importKey(
    "raw",
    buf(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const derived = await crypto.subtle.sign("HMAC", base, buf(enc.encode("lectureloop-state-v1")));
  return crypto.subtle.importKey("raw", derived, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

/** Signs a JSON payload that expires `ttlSeconds` from now: "<payload>.<signature>". */
export async function signState(
  payload: Record<string, unknown>,
  ttlSeconds: number,
  key: Uint8Array = envKey(),
  now = Date.now(),
): Promise<string> {
  const body = base64UrlEncode(
    enc.encode(JSON.stringify({ ...payload, exp: Math.floor(now / 1000) + ttlSeconds })),
  );
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(key), buf(enc.encode(body)));
  return `${body}.${base64UrlEncode(new Uint8Array(sig))}`;
}

/** The payload of a `signState` value, or null when the signature is wrong or it has expired. */
export async function verifyState<T extends Record<string, unknown>>(
  state: string,
  key: Uint8Array = envKey(),
  now = Date.now(),
): Promise<(T & { exp: number }) | null> {
  const [body, sig] = state.split(".");
  if (!body || !sig) return null;
  let ok = false;
  try {
    ok = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(key),
      buf(base64UrlDecode(sig)),
      buf(enc.encode(body)),
    );
  } catch {
    return null;
  }
  if (!ok) return null;
  try {
    const payload = JSON.parse(dec.decode(base64UrlDecode(body))) as T & { exp: number };
    if (typeof payload.exp !== "number" || payload.exp * 1000 < now) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Constant-time string comparison (for shared secrets such as the scheduler secret). */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** Random url-safe string (CSRF nonces). */
export function randomToken(bytes = 24): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(bytes)));
}
