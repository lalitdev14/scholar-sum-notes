import { Loader2, RotateCcw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { SavePlan } from "@/lib/save-plan";
import { cn } from "@/lib/utils";

/** "Save" on the Handwrite tab, or "Try again" when the typed notes couldn't be saved. */
export function SaveButton({
  saving,
  plan,
  retry = false,
  onSave,
}: {
  saving: boolean;
  plan: Pick<SavePlan, "disabled" | "reason">;
  retry?: boolean;
  onSave: () => void;
}) {
  const disabled = saving || plan.disabled;
  const reason = saving ? null : plan.reason;
  const label = retry ? "Try again" : "Save";
  const Icon = saving ? Loader2 : retry ? RotateCcw : Save;
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          {/* Disabled buttons get no pointer events; the wrapper carries the tooltip. */}
          <span
            tabIndex={plan.disabled && !saving ? 0 : -1}
            title={reason ?? undefined}
            data-testid="top-save-wrapper"
            className={cn(
              "inline-flex shrink-0",
              disabled && "cursor-not-allowed [&>*]:pointer-events-none",
            )}
          >
            <Button
              variant="outline"
              size="sm"
              className={cn(
                "gap-1.5 px-2.5 max-lg:h-10",
                retry && "border-destructive/50 text-destructive hover:text-destructive",
              )}
              onClick={onSave}
              disabled={disabled}
              aria-busy={saving}
              aria-label={saving ? "Saving" : reason ? `${label} — ${reason}` : label}
              data-testid="top-save"
            >
              <Icon
                className={cn(saving && "animate-spin motion-reduce:animate-none")}
                data-testid={saving ? "top-save-spinner" : undefined}
              />
              {saving ? "Saving…" : label}
            </Button>
          </span>
        </TooltipTrigger>
        {reason && <TooltipContent>{reason}</TooltipContent>}
      </Tooltip>
    </TooltipProvider>
  );
}
