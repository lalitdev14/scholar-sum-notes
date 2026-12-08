import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Camera, Loader2, Minus, Plus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Slider } from "@/components/ui/slider";
import {
  AVATAR_ACCEPT,
  AVATAR_MAX_ZOOM,
  AVATAR_MIN_ZOOM,
  INITIAL_CROP,
  clampZoom,
  panBy,
  previewPlacement,
  validateAvatarFile,
  type CropState,
} from "@/lib/avatar";
import {
  avatarUrlKey,
  loadAvatarImage,
  removeAvatar,
  renderAvatar,
  saveAvatar,
  useAvatarUrl,
  type LoadedImage,
} from "@/hooks/useAvatar";
import { cn, friendlyError } from "@/lib/utils";

const accent = "var(--home-accent)";
const fill = "var(--uni-primary, #57068c)";
const PREVIEW = 256;

const primaryBtn =
  "inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold text-white transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none";
const quietBtn =
  "inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-home-chip-line bg-transparent px-4 text-sm font-medium text-home-ink transition hover:border-home-chip-line-hover focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:text-home-muted motion-reduce:transition-none";
const textLink =
  "inline-flex items-center gap-1.5 rounded text-sm font-medium max-sm:min-h-10 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

/** Like `friendlyError`, but server status texts ("Internal Server Error") read as a plain retry. */
function photoError(err: unknown, fallback: string): string {
  const msg = friendlyError(err, fallback);
  return /server error|bad gateway|service unavailable|gateway timeout|^\d{3}\b/i.test(msg)
    ? fallback
    : msg;
}

/** Round photo with the initials as fallback (also used while the signed URL loads). */
export function AvatarCircle({
  path,
  initials,
  className,
  style,
  testId,
}: {
  path: string | null | undefined;
  initials: ReactNode;
  className?: string;
  style?: React.CSSProperties;
  testId?: string;
}) {
  const url = useAvatarUrl(path);
  const [failed, setFailed] = useState<string | null>(null);
  const showPhoto = !!url && failed !== url;
  return (
    <span
      className={cn("grid shrink-0 place-items-center overflow-hidden rounded-full", className)}
      style={style}
      data-testid={testId}
      data-has-photo={showPhoto ? "true" : "false"}
    >
      {showPhoto ? (
        <img
          src={url}
          alt=""
          className="h-full w-full object-cover"
          onError={() => setFailed(url)}
          data-testid={testId ? `${testId}-img` : undefined}
        />
      ) : (
        initials
      )}
    </span>
  );
}

/**
 * Profile header avatar with "Upload photo" / "Change photo" and "Remove photo"
 * (REQ-2026-12-01-profile-picture-upload, AC-1…AC-7). `onChange` updates the cached profile
 * so every place that shows the photo refreshes without a reload.
 */
export function AvatarUploader({
  userId,
  path,
  initials,
  onChange,
  children,
}: {
  userId: string;
  path: string | null;
  initials: string;
  onChange: (path: string | null) => void | Promise<void>;
  children?: ReactNode;
}) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const [error, setError] = useState<string | null>(null);
  const [image, setImage] = useState<LoadedImage | null>(null);
  const [opening, setOpening] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const hasPhoto = !!path;

  // Free the preview's object URL when the dialog closes.
  useEffect(() => {
    if (!image) return;
    return () => URL.revokeObjectURL(image.url);
  }, [image]);

  function fail(message: string) {
    setError(message);
    toast.error(message);
  }

  async function pick(file: File | undefined | null) {
    if (!file) return;
    setError(null);
    const check = validateAvatarFile(file);
    if (!check.ok) return fail(check.error);
    setOpening(true);
    try {
      setImage(await loadAvatarImage(file, check.kind));
    } catch (err) {
      fail(photoError(err, "We couldn't read this photo. Try another one."));
    } finally {
      setOpening(false);
    }
  }

  async function save(crop: CropState) {
    if (!image) return;
    const { blob, mime } = await renderAvatar(image, crop);
    const newPath = await saveAvatar(userId, blob, mime, path);
    // Show the new photo straight away from the local copy; the signed URL is used after.
    queryClient.setQueryData(avatarUrlKey(newPath), URL.createObjectURL(blob));
    await onChange(newPath);
    setImage(null);
    setError(null);
    toast.success("Photo updated");
  }

  async function remove() {
    setRemoving(true);
    try {
      await removeAvatar(userId, path);
      await onChange(null);
      setConfirmRemove(false);
      setError(null);
      toast.success("Photo removed");
    } catch (err) {
      setConfirmRemove(false);
      fail(photoError(err, "Couldn't remove your photo. Please try again."));
    } finally {
      setRemoving(false);
    }
  }

  const uploadLabel = hasPhoto ? "Change photo" : "Upload photo";

  return (
    <div className="flex items-center gap-4 sm:gap-6" data-testid="avatar-uploader">
      {/* Drop zone (desktop drag-and-drop); clicking it opens the same picker as the button. */}
      <div
        className={cn(
          "group relative shrink-0 cursor-pointer rounded-full outline-2 outline-offset-4 transition-[outline-color] motion-reduce:transition-none",
          dragOver ? "outline" : "outline-transparent",
        )}
        style={{ outlineColor: dragOver ? accent : undefined }}
        onClick={() => inputRef.current?.click()}
        onDragEnter={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setDragOver(true);
        }}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          void pick(e.dataTransfer.files?.[0]);
        }}
        aria-hidden="true"
        data-testid="avatar-dropzone"
        data-drag-over={dragOver ? "true" : "false"}
      >
        <AvatarCircle
          path={path}
          initials={initials}
          className="h-16 w-16 text-xl font-bold text-white sm:h-20 sm:w-20 sm:text-2xl"
          style={{ backgroundColor: fill }}
          testId="profile-avatar"
        />
        <span
          className={cn(
            "absolute -bottom-0.5 -right-0.5 grid h-7 w-7 place-items-center rounded-full border-2 border-home-page bg-home-block text-home-ink shadow-sm transition-opacity motion-reduce:transition-none",
            opening ? "opacity-100" : "opacity-90 group-hover:opacity-100",
          )}
        >
          {opening ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Camera className="h-3.5 w-3.5" />
          )}
        </span>
      </div>

      <div className="min-w-0">
        {children}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={opening || removing}
            className={textLink}
            style={{ color: accent, outlineColor: accent }}
            aria-describedby={error ? errorId : undefined}
            data-testid="avatar-upload"
          >
            {uploadLabel}
          </button>
          {hasPhoto && (
            <button
              type="button"
              onClick={() => setConfirmRemove(true)}
              disabled={opening || removing}
              className={cn(textLink, "text-home-muted hover:text-home-ink")}
              style={{ outlineColor: accent }}
              data-testid="avatar-remove"
            >
              Remove photo
            </button>
          )}
          <span className="hidden text-xs text-home-muted md:inline">
            or drop a photo on your picture
          </span>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={AVATAR_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // picking the same file again still fires
            void pick(file);
          }}
          data-testid="avatar-file-input"
        />
        {error && (
          <p
            id={errorId}
            className="mt-1.5 text-xs text-destructive"
            role="alert"
            data-testid="avatar-error"
          >
            {error}
          </p>
        )}
      </div>

      <CropDialog
        image={image}
        onCancel={() => setImage(null)}
        onSave={save}
        onError={(msg) => toast.error(msg)}
      />

      <AlertDialog open={confirmRemove} onOpenChange={(o) => !removing && setConfirmRemove(o)}>
        <AlertDialogContent className="max-w-[calc(100vw-2rem)] rounded-2xl sm:max-w-md motion-reduce:animate-none">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove your photo?</AlertDialogTitle>
            <AlertDialogDescription>
              Your photo is deleted and your initials show instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing} data-testid="avatar-remove-cancel">
              Keep photo
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void remove();
              }}
              disabled={removing}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="avatar-remove-confirm"
            >
              {removing && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Remove photo
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** AC-3: square crop with zoom (slider, +/-) and position (drag or arrow keys). */
function CropDialog({
  image,
  onCancel,
  onSave,
  onError,
}: {
  image: LoadedImage | null;
  onCancel: () => void;
  onSave: (crop: CropState) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [crop, setCrop] = useState<CropState>(INITIAL_CROP);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  const zoomId = useId();
  const hintId = useId();

  useEffect(() => {
    setCrop(INITIAL_CROP);
    setError(null);
    setSaving(false);
  }, [image]);

  if (!image) return <Dialog open={false} />;
  const place = previewPlacement(image.width, image.height, crop, PREVIEW);
  const move = (dx: number, dy: number) =>
    setCrop((c) => panBy(image.width, image.height, c, dx, dy, PREVIEW));
  const zoomTo = (z: number) => setCrop((c) => ({ ...c, zoom: clampZoom(z) }));

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await onSave(crop);
    } catch (err) {
      const msg = photoError(err, "Couldn't save your photo. Please try again.");
      setError(msg);
      onError(msg);
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onCancel()}>
      <DialogContent
        className="max-w-[calc(100vw-2rem)] gap-5 rounded-2xl border-home-line bg-home-block text-home-ink sm:max-w-md motion-reduce:animate-none"
        data-testid="avatar-crop-dialog"
      >
        <DialogHeader>
          <DialogTitle className="text-home-ink">Crop your photo</DialogTitle>
          <DialogDescription id={hintId} className="text-home-muted">
            Drag the photo or use the arrow keys to position it, and zoom to fit.
          </DialogDescription>
        </DialogHeader>

        <div
          className="relative mx-auto touch-none select-none overflow-hidden rounded-xl bg-home-icon-bg outline-2 outline-offset-2 focus-visible:outline"
          style={{ width: PREVIEW, height: PREVIEW, outlineColor: accent, cursor: "grab" }}
          tabIndex={0}
          role="group"
          aria-label="Photo position"
          aria-describedby={hintId}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d || d.id !== e.pointerId) return;
            move(e.clientX - d.x, e.clientY - d.y);
            drag.current = { ...d, x: e.clientX, y: e.clientY };
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 40 : 10;
            const keys: Record<string, [number, number]> = {
              ArrowLeft: [step, 0],
              ArrowRight: [-step, 0],
              ArrowUp: [0, step],
              ArrowDown: [0, -step],
            };
            const delta = keys[e.key];
            if (delta) {
              e.preventDefault();
              move(delta[0], delta[1]);
            } else if (e.key === "+" || e.key === "=") {
              e.preventDefault();
              zoomTo(crop.zoom + 0.25);
            } else if (e.key === "-") {
              e.preventDefault();
              zoomTo(crop.zoom - 0.25);
            }
          }}
          data-testid="avatar-crop-preview"
        >
          <img
            src={image.url}
            alt="Your photo, cropped"
            draggable={false}
            className="pointer-events-none absolute max-w-none"
            style={{
              left: place.left,
              top: place.top,
              width: place.width,
              height: place.height,
            }}
          />
          {/* Round guide: the photo shows as a circle around the app. */}
          <span
            className="pointer-events-none absolute inset-0 rounded-full"
            style={{ boxShadow: "0 0 0 999px rgb(0 0 0 / 0.4)" }}
            aria-hidden="true"
          />
          <span
            className="pointer-events-none absolute inset-0 rounded-full border-2 border-white/80"
            aria-hidden="true"
          />
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => zoomTo(crop.zoom - 0.25)}
            disabled={crop.zoom <= AVATAR_MIN_ZOOM}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-home-muted max-sm:h-10 max-sm:w-10 hover:text-home-ink focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-40"
            style={{ outlineColor: accent }}
            aria-label="Zoom out"
          >
            <Minus className="h-4 w-4" />
          </button>
          <Slider
            id={zoomId}
            min={AVATAR_MIN_ZOOM}
            max={AVATAR_MAX_ZOOM}
            step={0.01}
            value={[crop.zoom]}
            onValueChange={([z]) => zoomTo(z ?? AVATAR_MIN_ZOOM)}
            aria-label="Zoom"
            className="flex-1"
            data-testid="avatar-zoom"
          />
          <button
            type="button"
            onClick={() => zoomTo(crop.zoom + 0.25)}
            disabled={crop.zoom >= AVATAR_MAX_ZOOM}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-home-muted max-sm:h-10 max-sm:w-10 hover:text-home-ink focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-40"
            style={{ outlineColor: accent }}
            aria-label="Zoom in"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <p
            className="-mt-2 text-sm text-destructive"
            role="alert"
            data-testid="avatar-save-error"
          >
            {error}
          </p>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className={quietBtn}
            style={{ outlineColor: accent }}
            data-testid="avatar-cancel"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className={primaryBtn}
            style={{ backgroundColor: fill, outlineColor: accent }}
            data-testid="avatar-save"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Save photo
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
