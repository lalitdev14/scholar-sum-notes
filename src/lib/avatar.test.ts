import { describe, expect, test } from "bun:test";
import {
  AVATAR_ERRORS,
  AVATAR_MAX_INPUT_BYTES,
  avatarObjectPath,
  cropRect,
  INITIAL_CROP,
  isOwnAvatarPath,
  normalizeCrop,
  panBy,
  previewPlacement,
  validateAvatarFile,
} from "./avatar";

const MB = 1024 * 1024;

describe("validateAvatarFile", () => {
  test("accepts JPEG, PNG, WebP, HEIC and HEIF", () => {
    expect(validateAvatarFile({ name: "a.jpg", type: "image/jpeg", size: MB })).toEqual({
      ok: true,
      kind: "jpeg",
    });
    expect(validateAvatarFile({ name: "a.png", type: "image/png", size: MB })).toMatchObject({
      kind: "png",
    });
    expect(validateAvatarFile({ name: "a.webp", type: "image/webp", size: MB })).toMatchObject({
      kind: "webp",
    });
    expect(validateAvatarFile({ name: "a.heic", type: "image/heic", size: MB })).toMatchObject({
      kind: "heic",
    });
    expect(validateAvatarFile({ name: "a.heif", type: "image/heif", size: MB })).toMatchObject({
      kind: "heic",
    });
  });
  test("uses the extension when the browser gives no type (common for HEIC)", () => {
    expect(validateAvatarFile({ name: "IMG_0001.HEIC", type: "", size: MB })).toMatchObject({
      ok: true,
      kind: "heic",
    });
    expect(
      validateAvatarFile({ name: "me.jpeg", type: "application/octet-stream", size: MB }),
    ).toMatchObject({ ok: true, kind: "jpeg" });
  });
  test("rejects other types, even with an image extension", () => {
    expect(validateAvatarFile({ name: "a.gif", type: "image/gif", size: MB })).toEqual({
      ok: false,
      error: AVATAR_ERRORS.type,
    });
    expect(validateAvatarFile({ name: "a.jpg", type: "image/gif", size: MB }).ok).toBe(false);
    expect(validateAvatarFile({ name: "notes.pdf", type: "application/pdf", size: MB }).ok).toBe(
      false,
    );
    expect(validateAvatarFile({ name: "photo", type: "", size: MB }).ok).toBe(false);
    expect(validateAvatarFile({ name: "a.svg", type: "image/svg+xml", size: 10 }).ok).toBe(false);
  });
  test("10 MB is the limit", () => {
    expect(
      validateAvatarFile({ name: "a.jpg", type: "image/jpeg", size: AVATAR_MAX_INPUT_BYTES }).ok,
    ).toBe(true);
    expect(
      validateAvatarFile({ name: "a.jpg", type: "image/jpeg", size: AVATAR_MAX_INPUT_BYTES + 1 }),
    ).toEqual({ ok: false, error: AVATAR_ERRORS.size });
  });
  test("rejects empty files", () => {
    expect(validateAvatarFile({ name: "a.png", type: "image/png", size: 0 })).toEqual({
      ok: false,
      error: AVATAR_ERRORS.empty,
    });
  });
});

describe("cropRect", () => {
  test("zoom 1 is the largest centred square", () => {
    expect(cropRect(1200, 800, INITIAL_CROP)).toEqual({ sx: 200, sy: 0, size: 800 });
    expect(cropRect(800, 1200, INITIAL_CROP)).toEqual({ sx: 0, sy: 200, size: 800 });
    expect(cropRect(500, 500, INITIAL_CROP)).toEqual({ sx: 0, sy: 0, size: 500 });
  });
  test("zoom shrinks the square around the centre", () => {
    expect(cropRect(1000, 1000, { zoom: 2, panX: 0, panY: 0 })).toEqual({
      sx: 250,
      sy: 250,
      size: 500,
    });
  });
  test("pan moves to the edges and never outside the image", () => {
    expect(cropRect(1200, 800, { zoom: 1, panX: -1, panY: 0 })).toEqual({
      sx: 0,
      sy: 0,
      size: 800,
    });
    expect(cropRect(1200, 800, { zoom: 1, panX: 1, panY: 1 })).toEqual({
      sx: 400,
      sy: 0,
      size: 800,
    });
    const r = cropRect(1000, 600, { zoom: 9, panX: 5, panY: -5 });
    expect(r.size).toBe(150); // zoom clamped to 4
    expect(r.sx + r.size).toBeLessThanOrEqual(1000);
    expect(r.sy).toBe(0);
  });
  test("bad numbers fall back to safe values", () => {
    expect(normalizeCrop({ zoom: NaN, panX: Infinity, panY: NaN })).toEqual({
      zoom: 1,
      panX: 0,
      panY: 0,
    });
    expect(normalizeCrop({ zoom: 0.2, panX: 0, panY: 0 }).zoom).toBe(1);
  });
});

describe("panBy", () => {
  test("dragging right reveals the left side", () => {
    // 1200x800 at zoom 1: square 800, slack 200 each side, preview 400 px (scale 0.5)
    const next = panBy(1200, 800, INITIAL_CROP, 50, 0, 400);
    // 50 screen px = 100 image px = half the slack -> panX -0.5
    expect(next.panX).toBeCloseTo(-0.5);
    expect(next.panY).toBe(0); // no vertical slack at zoom 1
    expect(cropRect(1200, 800, next).sx).toBeCloseTo(100);
  });
  test("stops at the edge", () => {
    expect(panBy(1200, 800, INITIAL_CROP, 10_000, -10_000, 400)).toEqual({
      zoom: 1,
      panX: -1,
      panY: 0,
    });
  });
});

describe("previewPlacement", () => {
  test("the kept square fills the preview exactly", () => {
    const p = previewPlacement(1200, 800, { zoom: 2, panX: 0, panY: 0 }, 300);
    // square 400 at (400, 200); scale 0.75
    expect(p).toEqual({ left: -300, top: -150, width: 900, height: 600 });
  });
});

describe("paths", () => {
  test("own folder, timestamped, with the right extension", () => {
    expect(avatarObjectPath("u1", 123, "image/webp")).toBe("u1/avatar-123.webp");
    expect(avatarObjectPath("u1", 123, "image/jpeg")).toBe("u1/avatar-123.jpg");
  });
  test("isOwnAvatarPath only accepts this student's folder", () => {
    expect(isOwnAvatarPath("u1", "u1/avatar-1.webp")).toBe(true);
    expect(isOwnAvatarPath("u1", "u2/avatar-1.webp")).toBe(false);
    expect(isOwnAvatarPath("u1", "u1/../u2/a.webp")).toBe(false);
    expect(isOwnAvatarPath("u1", null)).toBe(false);
  });
});
