/**
 * Offline UI (REQ-2026-12-01-offline-notes-and-slides): the header's "Offline" pill, per-item
 * sync labels, and the "Needs internet" wrapper for features that can't work offline.
 */
import type { ReactNode } from "react";
import { CloudOff, Check, Loader2, AlertTriangle, HardDriveDownload } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useItemSyncState, useOfflineState } from "@/lib/offline/engine";
import { isParked } from "@/lib/offline/outbox";
import type { ItemSyncState } from "@/lib/offline/types";
import { cn } from "@/lib/utils";

/** Header pill: "Offline" while offline (with unsynced changes), nothing when online. */
export function OfflineIndicator({ className }: { className?: string }) {
  const s = useOfflineState();
  // A flashcard rating on its way the first time is not worth a flashing pill per card.
  // One waiting for study mode to be turned on again isn't shown at all.
  const pending = s.ops.filter(
    (o) => !isParked(o) && (!s.online || o.kind !== "review" || o.attempts > 0),
  ).length;
  if (s.online) {
    if (!pending) return null;
    return (
      <span
        role="status"
        data-testid="sync-indicator"
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold text-white",
          className,
        )}
      >
        <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
        <span className="hidden sm:inline">Syncing {pending}…</span>
        <span className="sm:hidden">{pending}</span>
      </span>
    );
  }
  return (
    <span
      role="status"
      aria-live="polite"
      data-testid="offline-indicator"
      title={
        pending
          ? `Offline — ${pending} change${pending === 1 ? "" : "s"} saved on this device will sync when you're back online`
          : "Offline — your notes and slides still save on this device"
      }
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-xs font-bold text-neutral-900 shadow-sm",
        className,
      )}
    >
      <CloudOff className="h-3.5 w-3.5" aria-hidden />
      <span data-offline-word>Offline</span>
      {pending > 0 && (
        <span
          className="rounded-full bg-neutral-900/10 px-1.5 tabular-nums"
          aria-label={`${pending} unsynced`}
        >
          {pending}
        </span>
      )}
    </span>
  );
}

const LABELS: Record<Exclude<ItemSyncState, null>, string> = {
  pending: "Saved on this device · will sync",
  syncing: "Syncing…",
  synced: "Synced",
  error: "Couldn't sync yet · will retry",
};

/** Sync state of one item (e.g. a class's notes). Renders nothing when there's nothing to say. */
export function SyncStateLabel({
  itemKey,
  pendingLabel,
  className,
}: {
  itemKey: string;
  /** Overrides the "pending" text (e.g. "Will upload" for slides). */
  pendingLabel?: string;
  className?: string;
}) {
  const state = useItemSyncState(itemKey);
  if (!state) return null;
  const Icon =
    state === "syncing"
      ? Loader2
      : state === "synced"
        ? Check
        : state === "error"
          ? AlertTriangle
          : HardDriveDownload;
  return (
    <span
      role="status"
      aria-live="polite"
      data-testid="sync-state"
      data-state={state}
      className={cn(
        "inline-flex min-w-0 items-center gap-1 text-xs font-medium",
        state === "error" ? "text-destructive" : "text-muted-foreground",
        className,
      )}
    >
      <Icon
        className={cn(
          "h-3.5 w-3.5 shrink-0",
          state === "syncing" && "animate-spin motion-reduce:animate-none",
        )}
        aria-hidden
      />
      <span className="truncate">
        {state === "pending" && pendingLabel ? pendingLabel : LABELS[state]}
      </span>
    </span>
  );
}

/**
 * Wraps a control that needs internet. Offline, the (already disabled) control gets a
 * "Needs internet" tooltip; online it renders the control unchanged.
 */
export function NeedsInternet({
  offline,
  children,
  label = "Needs internet",
  className,
}: {
  offline: boolean;
  children: ReactNode;
  label?: string;
  className?: string;
}) {
  if (!offline) return <>{children}</>;
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          {/* Disabled buttons get no pointer events; the wrapper carries the tooltip. */}
          <span
            tabIndex={0}
            title={label}
            aria-label={label}
            data-needs-internet=""
            className={cn("inline-flex cursor-not-allowed [&>*]:pointer-events-none", className)}
          >
            {children}
          </span>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** A short "Needs internet" notice for panels whose features can't work offline. */
export function OfflineNotice({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      role="status"
      data-testid="needs-internet-notice"
      className={cn(
        "flex items-center gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-sm text-muted-foreground",
        className,
      )}
    >
      <CloudOff className="h-4 w-4 shrink-0" aria-hidden />
      <span>
        <span className="font-semibold text-foreground">Needs internet.</span> {children}
      </span>
    </p>
  );
}
