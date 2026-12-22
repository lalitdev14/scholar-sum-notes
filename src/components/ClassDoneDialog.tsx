import { useEffect, useState } from "react";
import { CheckCircle2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useClassCompletionMutations, useMyCompletions } from "@/lib/academic-calendar-client";
import { isIsoDate, isoToday } from "@/lib/academic-calendar";
import { NYU_TIME_ZONE } from "@/lib/next-lecture";
import { cn, friendlyError } from "@/lib/utils";

/** "Dec 21" / "Dec 21, 2025" for a "YYYY-MM-DD" date. */
function shortDoneDate(iso: string, now = new Date()): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y!, m! - 1, d!, 12));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    ...(y !== now.getFullYear() ? { year: "numeric" } : {}),
  }).format(date);
}

/** Marking done (and undoing it) with a toast that offers Undo. */
function useClassDoneActions() {
  const { mark, undo } = useClassCompletionMutations();
  const undoDone = (classId: string, subject: string) =>
    undo.mutate(
      { classId },
      {
        onSuccess: () => toast.success(`${subject} is back in your countdown`),
        onError: (e) => toast.error(friendlyError(e, "Couldn't undo. Please try again.")),
      },
    );
  const markDone = (classId: string, subject: string, completedOn: string, onDone?: () => void) =>
    mark.mutate(
      { classId, completedOn },
      {
        onSuccess: () => {
          onDone?.();
          toast.success(`${subject} is done for you`, {
            description: "No more countdown, class timer or reminders for it.",
            action: { label: "Undo", onClick: () => undoDone(classId, subject) },
          });
        },
        onError: (e) => toast.error(friendlyError(e, "Couldn't save. Please try again.")),
      },
    );
  return { markDone, undoDone, busy: mark.isPending || undo.isPending };
}

/**
 * "My final for this class is done": the student picks the date (default today, New York) from
 * which the class has no lectures, class timer or reminders for them.
 */
export function MarkClassDoneDialog({
  open,
  onOpenChange,
  classId,
  subject,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  classId: string;
  subject: string;
}) {
  const { markDone, busy } = useClassDoneActions();
  const [date, setDate] = useState("");
  useEffect(() => {
    if (open) setDate(isoToday(new Date(), NYU_TIME_ZONE));
  }, [open]);
  const valid = isIsoDate(date);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-[1.25rem] sm:max-w-md" data-testid="class-done-dialog">
        <DialogHeader>
          <DialogTitle className="text-xl">This class is over for me</DialogTitle>
          <DialogDescription>
            Your final for {subject} is done? From this date there's no countdown, class timer or
            reminder for it. You can undo this any time.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) markDone(classId, subject, date, () => onOpenChange(false));
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="class-done-date">Final / last class on</Label>
            <Input
              id="class-done-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="h-10 w-full sm:w-56"
              data-testid="class-done-date"
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              className="rounded-full"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="rounded-full font-semibold"
              disabled={!valid || busy}
              data-testid="class-done-confirm"
            >
              Mark class done
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Class page: "My final for this class is done" button, or, once marked, "Class done for you
 * (Dec 21) · Undo".
 */
export function ClassDoneControl({
  classId,
  subject,
  className,
}: {
  classId: string;
  subject: string;
  className?: string;
}) {
  const { data: done } = useMyCompletions();
  const { undoDone, busy } = useClassDoneActions();
  const [open, setOpen] = useState(false);
  const completedOn = done?.[classId];

  if (completedOn) {
    return (
      <span
        className={cn("inline-flex items-center gap-1.5 text-sm text-muted-foreground", className)}
        data-testid="class-done-state"
      >
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        <span>Class done for you · {shortDoneDate(completedOn)}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-primary"
          onClick={() => undoDone(classId, subject)}
          disabled={busy}
          data-testid="class-done-undo"
        >
          <Undo2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          Undo
        </Button>
      </span>
    );
  }
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={cn("h-7 px-2 text-muted-foreground", className)}
        onClick={() => setOpen(true)}
        data-testid="class-done-open"
      >
        <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
        My final for this class is done
      </Button>
      <MarkClassDoneDialog open={open} onOpenChange={setOpen} classId={classId} subject={subject} />
    </>
  );
}
