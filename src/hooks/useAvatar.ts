import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  AVATAR_BUCKET,
  AVATAR_ERRORS,
  AVATAR_QUALITY_STEPS,
  AVATAR_SIZE,
  AVATAR_TARGET_BYTES,
  AVATAR_URL_TTL,
  avatarObjectPath,
  cropRect,
  isOwnAvatarPath,
  type AvatarKind,
  type CropState,
} from "@/lib/avatar";

/** Cache key of the signed URL for one stored photo path. */
export const avatarUrlKey = (path: string | null | undefined) => ["avatar-url", path ?? null];

/**
 * AC-6: the photo is shown through a short-lived signed URL (1 hour), refreshed before it
 * expires. `null` while there is no photo or the link can't be made (initials show instead).
 */
export function useAvatarUrl(path: string | null | undefined): string | null {
  const { data } = useQuery({
    queryKey: avatarUrlKey(path),
    queryFn: async () => {
      if (!path) return null;
      const { data, error } = await supabase.storage
        .from(AVATAR_BUCKET)
        .createSignedUrl(path, AVATAR_URL_TTL);
      if (error) throw error;
      return data?.signedUrl ?? null;
    },
    enabled: !!path,
    staleTime: (AVATAR_URL_TTL - 600) * 1000,
    refetchInterval: (AVATAR_URL_TTL - 600) * 1000,
    retry: 1,
  });
  return path ? (data ?? null) : null;
}

export type LoadedImage = { url: string; width: number; height: number; img: HTMLImageElement };

/**
 * Decodes the picked file in the browser. HEIC only decodes where the browser supports it
 * (Safari); elsewhere the student gets the "try JPEG or PNG" message (AC-2 / design notes).
 */
export function loadAvatarImage(file: Blob, kind: AvatarKind): Promise<LoadedImage> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        URL.revokeObjectURL(url);
        reject(
          new Error(kind === "heic" ? AVATAR_ERRORS.heicUnsupported : AVATAR_ERRORS.unreadable),
        );
        return;
      }
      resolve({ url, width: img.naturalWidth, height: img.naturalHeight, img });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(kind === "heic" ? AVATAR_ERRORS.heicUnsupported : AVATAR_ERRORS.unreadable));
    };
    img.src = url;
  });
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * AC-3: draws the chosen square into a 512×512 canvas and compresses it (WebP, or JPEG where
 * the browser can't encode WebP), stepping the quality down until it is at most ~300 KB.
 */
export async function renderAvatar(
  image: LoadedImage,
  crop: CropState,
): Promise<{ blob: Blob; mime: "image/webp" | "image/jpeg" }> {
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(AVATAR_ERRORS.unreadable);
  // White under transparent PNGs (JPEG has no transparency).
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  const { sx, sy, size } = cropRect(image.width, image.height, crop);
  ctx.drawImage(image.img, sx, sy, size, size, 0, 0, AVATAR_SIZE, AVATAR_SIZE);

  let mime: "image/webp" | "image/jpeg" = "image/webp";
  let best: Blob | null = null;
  for (const q of AVATAR_QUALITY_STEPS) {
    let blob = await toBlob(canvas, mime, q);
    if (blob && blob.type !== mime) {
      // No WebP encoder (older Safari): switch to JPEG.
      mime = "image/jpeg";
      blob = await toBlob(canvas, mime, q);
    }
    if (!blob) continue;
    best = blob;
    if (blob.size <= AVATAR_TARGET_BYTES) break;
  }
  if (!best) throw new Error(AVATAR_ERRORS.unreadable);
  return { blob: best, mime };
}

function assertOnline() {
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    throw new Error(AVATAR_ERRORS.offline);
}

/**
 * Uploads the new photo to the student's own folder, points their profile at it, then
 * deletes the previous file. If saving the profile fails the new file is removed again, so
 * the previous photo (or initials) stays (AC-7). Returns the new path.
 */
export async function saveAvatar(
  userId: string,
  blob: Blob,
  mime: "image/webp" | "image/jpeg",
  previousPath: string | null,
): Promise<string> {
  assertOnline();
  const path = avatarObjectPath(userId, Date.now(), mime);
  const bucket = supabase.storage.from(AVATAR_BUCKET);
  const { error: uploadError } = await bucket.upload(path, blob, {
    contentType: mime,
    cacheControl: "3600",
    upsert: false,
  });
  if (uploadError) throw uploadError;
  const { error: updateError } = await supabase
    .from("profiles")
    .update({ avatar_path: path })
    .eq("id", userId);
  if (updateError) {
    await bucket.remove([path]).catch(() => undefined);
    throw updateError;
  }
  if (isOwnAvatarPath(userId, previousPath) && previousPath !== path) {
    // Best effort: a leftover old file is invisible to everyone, so don't fail the save.
    await bucket.remove([previousPath]).catch(() => undefined);
  }
  return path;
}

/** AC-5: clears the profile's photo and deletes the stored file. */
export async function removeAvatar(userId: string, path: string | null): Promise<void> {
  assertOnline();
  const { error } = await supabase.from("profiles").update({ avatar_path: null }).eq("id", userId);
  if (error) throw error;
  if (isOwnAvatarPath(userId, path)) {
    const { error: removeError } = await supabase.storage.from(AVATAR_BUCKET).remove([path]);
    if (removeError) console.warn("Couldn't delete the old photo file", removeError);
  }
}
