import { describe, expect, it } from "bun:test";
import { isSha256Hex, sha256Hex, verifyClaimedHash } from "./slide-hash";

const ABC = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
const EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

describe("sha256Hex", () => {
  it("matches the standard test vectors", async () => {
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe(ABC);
    expect(await sha256Hex(new Uint8Array())).toBe(EMPTY);
  });
  it("gives the same hash for a Blob, an ArrayBuffer and a Uint8Array view", async () => {
    const bytes = new TextEncoder().encode("xxabcxx");
    const view = bytes.subarray(2, 5);
    expect(await sha256Hex(view)).toBe(ABC);
    expect(await sha256Hex(new Blob(["abc"]))).toBe(ABC);
    expect(await sha256Hex(new TextEncoder().encode("abc").buffer as ArrayBuffer)).toBe(ABC);
  });
});

describe("verifyClaimedHash", () => {
  it("accepts the matching hash only", async () => {
    const data = new TextEncoder().encode("abc");
    expect(await verifyClaimedHash(data, ABC)).toBe(true);
    expect(await verifyClaimedHash(data, EMPTY)).toBe(false);
  });
  it("detects a single changed byte", async () => {
    expect(await verifyClaimedHash(new TextEncoder().encode("abd"), ABC)).toBe(false);
  });
  it("rejects malformed claims", async () => {
    const data = new TextEncoder().encode("abc");
    expect(await verifyClaimedHash(data, ABC.toUpperCase())).toBe(false);
    expect(await verifyClaimedHash(data, ABC.slice(1))).toBe(false);
    expect(isSha256Hex(ABC)).toBe(true);
    expect(isSha256Hex(`${ABC.slice(1)}g`)).toBe(false);
    expect(isSha256Hex(42)).toBe(false);
  });
});
