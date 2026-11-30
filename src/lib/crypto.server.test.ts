import { describe, expect, test } from "bun:test";
import {
  base64UrlEncode,
  decryptSecret,
  encryptSecret,
  parseKey,
  safeEqual,
  signState,
  verifyState,
} from "./crypto.server";

const key = crypto.getRandomValues(new Uint8Array(32));
const otherKey = crypto.getRandomValues(new Uint8Array(32));

describe("AES-GCM token encryption", () => {
  test("round-trips and never contains the plaintext", async () => {
    const secret = "1//0refresh-token-ÄÖ-🙂";
    const enc = await encryptSecret(secret, key);
    expect(enc.startsWith("v1.")).toBe(true);
    expect(enc).not.toContain("refresh");
    expect(await decryptSecret(enc, key)).toBe(secret);
  });
  test("random IV: same input encrypts differently", async () => {
    expect(await encryptSecret("x", key)).not.toBe(await encryptSecret("x", key));
  });
  test("wrong key or tampering fails", async () => {
    const enc = await encryptSecret("secret", key);
    await expect(decryptSecret(enc, otherKey)).rejects.toThrow();
    const parts = enc.split(".");
    const ct = parts[2]!;
    const tampered = `${parts[0]}.${parts[1]}.${ct[0] === "A" ? "B" : "A"}${ct.slice(1)}`;
    await expect(decryptSecret(tampered, key)).rejects.toThrow();
    await expect(decryptSecret("garbage", key)).rejects.toThrow();
  });
  test("key must be 32 bytes of base64", () => {
    expect(() => parseKey("")).toThrow(/not set/);
    expect(() => parseKey(base64UrlEncode(new Uint8Array(16)))).toThrow(/32 bytes/);
    const std = btoa(String.fromCharCode(...key));
    expect(parseKey(std)).toEqual(key);
  });
});

describe("signed OAuth state", () => {
  test("verifies and returns the payload", async () => {
    const s = await signState({ u: "user-1", n: "nonce" }, 600, key);
    expect(await verifyState(s, key)).toMatchObject({ u: "user-1", n: "nonce" });
  });
  test("rejects another key, tampering and expiry", async () => {
    const s = await signState({ u: "user-1" }, 600, key);
    expect(await verifyState(s, otherKey)).toBeNull();
    const [body, sig] = s.split(".");
    const forged = base64UrlEncode(
      new TextEncoder().encode(JSON.stringify({ u: "user-2", exp: 9e9 })),
    );
    expect(await verifyState(`${forged}.${sig}`, key)).toBeNull();
    expect(await verifyState(`${body}`, key)).toBeNull();
    const old = await signState({ u: "user-1" }, 60, key, Date.now() - 120_000);
    expect(await verifyState(old, key)).toBeNull();
  });
  test("safeEqual", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});
