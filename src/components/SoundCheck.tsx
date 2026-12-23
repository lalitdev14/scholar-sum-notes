import { CircleCheck, Loader2, MicOff } from "lucide-react";
import type { RefObject } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  METER_MAX_DB,
  METER_MIN_DB,
  OPTIMAL_SPEECH_DBFS,
  formatDb,
  levelState,
  meterFraction,
} from "@/lib/sound-check";

const MESSAGES = {
  listening: "Listening to the room…",
  quiet: "Too quiet — move closer or speak up",
  good: "Good — clear enough to transcribe",
} as const;

/**
 * The room sound check, opened as a modal dialog every time recording starts: a live level bar
 * with a marker at the fixed optimal speech level. The fill is red below the marker and green at
 * or above it, and the state is also given as text and an icon. Recording starts by itself after
 * ~1 s in green (the parent then closes the dialog), or with "Start anyway"; "Cancel", Esc and the
 * close button all cancel. Centred on desktop, a bottom sheet on phones. Focus is trapped inside
 * and goes back to `returnFocusRef` (the record button) when it closes. The status line is
 * announced only when the state changes, never on every level change.
 */
export function SoundCheckDialog({
  open,
  db,
  onStartAnyway,
  onCancel,
  returnFocusRef,
}: {
  open: boolean;
  /** Smoothed input level (dBFS), or null before the first reading. */
  db: number | null;
  onStartAnyway: () => void;
  onCancel: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}) {
  const state = levelState(db);
  const level = db ?? METER_MIN_DB;
  const Icon = state === "good" ? CircleCheck : state === "quiet" ? MicOff : Loader2;
  const markerPct = `${(meterFraction(OPTIMAL_SPEECH_DBFS) * 100).toFixed(1)}%`;
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent
        className={cn(
          "gap-3 text-sm sm:max-w-md",
          // Phones: a bottom sheet across the full width.
          "max-sm:top-auto max-sm:bottom-0 max-sm:w-full max-sm:max-w-none max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-2xl max-sm:border-x-0 max-sm:border-b-0 max-sm:pb-[max(1.5rem,env(safe-area-inset-bottom))]",
          "max-sm:data-[state=open]:zoom-in-100 max-sm:data-[state=open]:slide-in-from-bottom-8 max-sm:data-[state=closed]:zoom-out-100 max-sm:data-[state=closed]:slide-out-to-bottom-8",
          "motion-reduce:data-[state=open]:animate-none motion-reduce:data-[state=closed]:animate-none",
        )}
        onCloseAutoFocus={(e) => {
          const target = returnFocusRef?.current;
          if (!target) return;
          e.preventDefault();
          target.focus();
        }}
        data-testid="sound-check"
        data-level={state}
      >
        <DialogHeader className="text-left">
          <DialogTitle>Sound check</DialogTitle>
          <DialogDescription>
            Recording starts once the bar stays green for a moment.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-start justify-between gap-2">
          <p
            role="status"
            aria-live="polite"
            className={cn(
              "flex items-center gap-1.5 font-medium",
              state === "quiet" && "text-red-700 dark:text-red-400",
              state === "good" && "text-green-700 dark:text-green-400",
            )}
            data-testid="sound-check-message"
          >
            <Icon
              className={cn(
                "h-4 w-4 shrink-0",
                state === "listening" && "animate-spin motion-reduce:animate-none",
              )}
              aria-hidden="true"
            />
            {MESSAGES[state]}
          </p>
          <span
            className="shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground"
            data-testid="sound-check-db"
          >
            {db === null ? "— dB" : formatDb(db)}
          </span>
        </div>
        <div
          role="meter"
          aria-label="Room sound level"
          aria-valuemin={METER_MIN_DB}
          aria-valuemax={METER_MAX_DB}
          aria-valuenow={Math.round(level)}
          aria-valuetext={
            db === null
              ? "Listening"
              : `${formatDb(level)}, ${state === "good" ? "good" : "too quiet"} (optimal level ${formatDb(OPTIMAL_SPEECH_DBFS)})`
          }
          className="relative h-3 overflow-hidden rounded-full bg-muted ring-1 ring-inset ring-border"
          data-testid="sound-meter"
        >
          <div
            className={cn(
              "h-full transition-[width] duration-100 ease-out motion-reduce:transition-none",
              state === "good" ? "bg-green-600 dark:bg-green-500" : "bg-red-600 dark:bg-red-500",
            )}
            style={{ width: `${(meterFraction(level) * 100).toFixed(1)}%` }}
            data-testid="sound-meter-fill"
          />
          <div
            className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground"
            style={{ left: markerPct }}
            data-testid="sound-meter-marker"
            aria-hidden="true"
          />
        </div>
        <div className="relative h-4 text-[11px] text-muted-foreground" aria-hidden="true">
          <span className="absolute left-0">Quiet</span>
          <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: markerPct }}>
            ▲ Optimal
          </span>
          <span className="absolute right-0">Loud</span>
        </div>
        <DialogFooter className="gap-2 max-sm:static max-sm:mx-0 max-sm:mb-0 max-sm:border-0 max-sm:p-0 sm:gap-2 sm:space-x-0">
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
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
