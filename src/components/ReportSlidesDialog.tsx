import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Flag, Loader2 } from "lucide-react";
import { reportSharedSlide } from "@/lib/shared-slides.functions";
import { REPORT_REASONS, type ReportReason } from "@/lib/shared-slides";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { friendlyError } from "@/lib/utils";

/** "Report" on a deck shared with the class: a reason and optional details, seen by admins. */
export function ReportSlidesDialog({
  target,
  classId,
  onClose,
}: {
  target: { id: string; title: string } | null;
  classId: string;
  onClose: () => void;
}) {
  const send = useServerFn(reportSharedSlide);
  const [reason, setReason] = useState<ReportReason | "">("");
  const [details, setDetails] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!target) return;
    setReason("");
    setDetails("");
  }, [target]);

  async function submit() {
    if (!target || !reason) return;
    setSending(true);
    try {
      const res = await send({ data: { id: target.id, classId, reason, details } });
      toast.success(
        res.already ? "You already reported these slides" : "Thanks — an admin will review it",
      );
      onClose();
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't send the report"));
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={Boolean(target)} onOpenChange={(o) => !o && !sending && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="report-slides-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Flag className="h-5 w-5 text-primary" /> Report shared slides
          </DialogTitle>
          <DialogDescription>
            Tell an admin what's wrong with "{target?.title}". Your report is private.
          </DialogDescription>
        </DialogHeader>
        <RadioGroup
          value={reason}
          onValueChange={(v) => setReason(v as ReportReason)}
          aria-label="Reason"
          className="gap-2"
        >
          {REPORT_REASONS.map((r) => (
            <Label
              key={r.id}
              htmlFor={`report-${r.id}`}
              className="flex cursor-pointer items-center gap-2.5 rounded-md border border-border px-3 py-2.5 font-normal"
            >
              <RadioGroupItem id={`report-${r.id}`} value={r.id} />
              {r.label}
            </Label>
          ))}
        </RadioGroup>
        <div className="space-y-1.5">
          <Label htmlFor="report-details">Details (optional)</Label>
          <Textarea
            id="report-details"
            value={details}
            maxLength={500}
            rows={3}
            onChange={(e) => setDetails(e.target.value)}
          />
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onClose} disabled={sending}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={!reason || sending}>
            {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Send report
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
