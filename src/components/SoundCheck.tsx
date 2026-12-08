import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { METER_MAX_DB, METER_MIN_DB, formatDb, meterFraction } from "@/lib/sound-check";

export const DBFS_HELP =
  "Levels are dBFS: relative to your microphone's maximum input (0 dB), not a calibrated sound-level meter.";

/**
 * The pre-recording room sound check: a live dBFS meter with the optimal-level marker, a status
 * line for screen readers (it changes only when the state does, never on every level change),
 * and "Start anyway" / "Cancel".
 */
export function SoundCheckPanel({
  db,
  threshold,
  ok,
  onStartAnyway,
  onCancel,
}: {
  /** Smoothed input level, or null before the first reading. */
  db: number | null;
  threshold: number;
  /** The level is at or above the threshold (recording starts after ~1 s of this). */
  ok: boolean;
  onStartAnyway: () => void;
  onCancel: () => void;
}) {
  const level = db ?? METER_MIN_DB;
  const message =
    db === null
      ? "Listening to the room…"
      : ok
        ? "Sound detected — starting in a moment…"
        : "Not enough audible sound to transcribe";
  return (
    <div
      className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm"
      data-testid="sound-check"
    >
      <div className="flex items-baseline justify-between gap-2">
        <p
          role="status"
          aria-live="polite"
          className={cn("font-medium", db !== null && !ok && "text-amber-700 dark:text-amber-400")}
          data-testid="sound-check-message"
        >
          {message}
        </p>
        <span
          className="shrink-0 tabular-nums text-muted-foreground"
          title={DBFS_HELP}
          data-testid="sound-check-db"
        >
          {db === null ? "— dB" : formatDb(db)}
        </span>
      </div>
      {db !== null && !ok && (
        <p className="text-xs text-muted-foreground">
          Tip: move closer to the speaker or turn up the mic.
        </p>
      )}
      <div
        role="meter"
        aria-label="Room sound level"
        aria-valuemin={METER_MIN_DB}
        aria-valuemax={METER_MAX_DB}
        aria-valuenow={Math.round(level)}
        aria-valuetext={`${formatDb(level)}FS, optimal level ${formatDb(threshold)}FS`}
        title={DBFS_HELP}
        className="relative h-3 overflow-hidden rounded-full bg-muted"
        data-testid="sound-meter"
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-100 ease-out motion-reduce:transition-none",
            ok ? "bg-primary" : "bg-muted-foreground/50",
          )}
          style={{ width: `${(meterFraction(level) * 100).toFixed(1)}%` }}
        />
        <div
          className="absolute inset-y-0 w-0.5 bg-foreground"
          style={{ left: `${(meterFraction(threshold) * 100).toFixed(1)}%` }}
          data-testid="sound-meter-marker"
          aria-hidden="true"
        />
      </div>
      <div className="flex justify-between text-[11px] text-muted-foreground" aria-hidden="true">
        <span>Quiet</span>
        <span>Optimal level {formatDb(threshold)}</span>
        <span>Loud</span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          onClick={onStartAnyway}
          disabled={db === null}
          data-testid="sound-check-start"
        >
          Start anyway
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel} data-testid="sound-check-cancel">
          Cancel
        </Button>
      </div>
    </div>
  );
}
