/**
 * Profile picture rules and crop math (REQ-2026-12-01-profile-picture-upload).
 * Pure functions only, so they are unit tested without a browser; the canvas and storage
 * work lives in `src/hooks/useAvatar.ts` and `src/components/AvatarUploader.tsx`.
 */

export const AVATAR_BUCKET = "avatars";
/** Largest photo a student may pick (before it is resized in the browser). */
export const AVATAR_MAX_INPUT_BYTES = 10 * 1024 * 1024;
/** Side of the stored square image, in pixels. */
export const AVATAR_SIZE = 512;
/** Target size of the stored image; quality steps down until it fits. */
export const AVATAR_TARGET_BYTES = 300 * 1024;
export const AVATAR_MIN_ZOOM = 1;
export const AVATAR_MAX_ZOOM = 4;
/** Lifetime of the signed URL used to show the photo (seconds). */
export const AVATAR_URL_TTL = 3600;

export type AvatarKind = "jpeg" | "png" | "webp" | "heic";

export const AVATAR_ACCEPT =
  "image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif";

export const AVATAR_ERRORS = {
  type: "Choose a JPEG, PNG, WebP or HEIC photo.",
  size: "This photo is larger than 10 MB. Choose a smaller one.",
  empty: "This file is empty. Choose another photo.",
  heicUnsupported: "This photo format isn't supported by your browser — try JPEG or PNG",
  unreadable: "We couldn't read this photo. Try another one.",
  offline: "You're offline. Connect to the internet and try again.",
} as const;

const MIME_KIND: Record<string, AvatarKind> = {
  "image/jpeg": "jpeg",
  "image/jpg": "jpeg",
  "image/pjpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heic",
  "image/heic-sequence": "heic",
  "image/heif-sequence": "heic",
};

const EXT_KIND: Record<string, AvatarKind> = {
  jpg: "jpeg",
  jpeg: "jpeg",
  png: "png",
  webp: "webp",
  heic: "heic",
  heif: "heic",
};

export type AvatarFileCheck = { ok: true; kind: AvatarKind } | { ok: false; error: string };

/**
 * AC-2: only JPEG, PNG, WebP and HEIC/HEIF up to 10 MB. The MIME type decides when the
 * browser gives one; HEIC files often arrive with an empty type, so the extension is the
 * fallback only then (a known-but-wrong type such as `image/gif` is refused).
 */
export function validateAvatarFile(file: {
  name: string;
  type: string;
  size: number;
}): AvatarFileCheck {
  const type = (file.type || "").toLowerCase().trim();
  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  const kind = type
    ? (MIME_KIND[type] ?? (type === "application/octet-stream" ? EXT_KIND[ext] : undefined))
    : EXT_KIND[ext];
  if (!kind) return { ok: false, error: AVATAR_ERRORS.type };
  if (file.size <= 0) return { ok: false, error: AVATAR_ERRORS.empty };
  if (file.size > AVATAR_MAX_INPUT_BYTES) return { ok: false, error: AVATAR_ERRORS.size };
  return { ok: true, kind };
}

/** Crop state: zoom (1 = the largest centred square) and pan, each axis in [-1, 1]. */
export type CropState = { zoom: number; panX: number; panY: number };
export const INITIAL_CROP: CropState = { zoom: 1, panX: 0, panY: 0 };

/** Source square (in image pixels) to draw into the 512×512 output. */
export type CropRect = { sx: number; sy: number; size: number };

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function clampZoom(zoom: number): number {
  return Number.isFinite(zoom) ? clamp(zoom, AVATAR_MIN_ZOOM, AVATAR_MAX_ZOOM) : AVATAR_MIN_ZOOM;
}

export function normalizeCrop(crop: CropState): CropState {
  return {
    zoom: clampZoom(crop.zoom),
    panX: Number.isFinite(crop.panX) ? clamp(crop.panX, -1, 1) : 0,
    panY: Number.isFinite(crop.panY) ? clamp(crop.panY, -1, 1) : 0,
  };
}

/**
 * The square of the image that is kept. At zoom 1 it is the largest centred square
 * (the short side); zooming shrinks it. Pan -1/1 moves it to the left/top or right/bottom
 * edge, so the square never leaves the image.
 */
export function cropRect(width: number, height: number, crop: CropState): CropRect {
  const { zoom, panX, panY } = normalizeCrop(crop);
  const size = Math.min(width, height) / zoom;
  const slackX = width - size;
  const slackY = height - size;
  return {
    sx: (slackX / 2) * (1 + panX),
    sy: (slackY / 2) * (1 + panY),
    size,
  };
}

/**
 * Moves the crop by a drag of (dx, dy) screen pixels on a square preview `previewSize` wide:
 * dragging the photo right shows more of its left side, like any photo cropper.
 */
export function panBy(
  width: number,
  height: number,
  crop: CropState,
  dx: number,
  dy: number,
  previewSize: number,
): CropState {
  const c = normalizeCrop(crop);
  const { size } = cropRect(width, height, c);
  const scale = previewSize / size; // screen px per image px
  const slackX = (width - size) / 2;
  const slackY = (height - size) / 2;
  return normalizeCrop({
    zoom: c.zoom,
    panX: slackX > 0 ? c.panX - dx / scale / slackX : 0,
    panY: slackY > 0 ? c.panY - dy / scale / slackY : 0,
  });
}

/**
 * How to place the whole image inside a square preview so that `cropRect` fills it exactly
 * (CSS: absolute image with this left/top/width/height, in preview pixels).
 */
export function previewPlacement(
  width: number,
  height: number,
  crop: CropState,
  previewSize: number,
): { left: number; top: number; width: number; height: number } {
  const { sx, sy, size } = cropRect(width, height, crop);
  const scale = previewSize / size;
  return { left: -sx * scale, top: -sy * scale, width: width * scale, height: height * scale };
}

/** Object path inside the `avatars` bucket: `<user id>/avatar-<timestamp>.<ext>`. */
export function avatarObjectPath(
  userId: string,
  timestamp: number,
  mime: "image/webp" | "image/jpeg",
): string {
  return `${userId}/avatar-${timestamp}.${mime === "image/webp" ? "webp" : "jpg"}`;
}

/** True when `path` is a file in this student's own folder (never act on anyone else's). */
export function isOwnAvatarPath(userId: string, path: string | null | undefined): path is string {
  return !!path && path.startsWith(`${userId}/`) && path.length <= 300 && !path.includes("..");
}

/** JPEG/WebP quality steps tried in order until the image is at most AVATAR_TARGET_BYTES. */
export const AVATAR_QUALITY_STEPS = [0.86, 0.78, 0.68, 0.56, 0.45] as const;
