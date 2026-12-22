import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, CheckCircle2, Copy, FileUp, Info, Loader2, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  adminFinishSharedSlideUpload,
  adminStartSharedSlideUpload,
  finishSharedSlideUpload,
  startSharedSlideUpload,
} from "@/lib/shared-slides.functions";
import {
  LOW_TEXT_NOTE,
  RIGHTS_CONFIRMATION,
  SHARED_BUCKET,
  SHARED_SLIDE_MAX_BYTES,
  SHARED_TITLE_MAX,
  shortDate,
  slideFileType,
  titleFromFileName,
  type SlideContentType,
} from "@/lib/shared-slides";
import { fingerprintPages, isLowText, type TextFingerprint } from "@/lib/slide-similarity";
import { sha256Hex } from "@/lib/slide-hash";
import { useUploadProgress } from "@/components/UploadProgress";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, friendlyError } from "@/lib/utils";

type Match = { id: string; title: string; createdAt: string; percent: number };
type Step =
  | { name: "form" }
  | { name: "checking"; label: string }
  | { name: "exact" | "content_block" | "content_warn"; match: Match }
  | { name: "uploading" }
  | { name: "done"; id: string };

type Prepared = {
  file: File;
  contentType: SlideContentType;
  sha256: string;
  fingerprint: TextFingerprint | null;
  pageCount: number | null;
};

export type ShareSlidesDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** "admin" uses the admin portal's functions (no daily limit, shared as LectureLoop). */
  mode?: "student" | "admin";
  /** The class to share with (students), or the preselected class (admins). */
  classId?: string | undefined;
  /** Admins pick the class from these. */
  classes?: { id: string; label: string }[];
  className?: string;
  /** Called with the new deck once it's shared. */
  onShared?: (id: string, classId: string) => void;
  /** "Open it" on a duplicate: shows the deck that's already shared. */
  onOpenExisting?: (id: string, classId: string) => void;
};

/**
 * "Share slides with class": pick a PDF/PPTX, confirm the right to share, give it a title and
 * an optional lecture date. Before uploading, the file's SHA-256 and text fingerprint are
 * checked against the class's shared decks: an exact copy or a ≥ 90% match is blocked, a
 * 70–89% match asks "Upload anyway?". Decks with almost no text only get the exact check.
 */
export function ShareSlidesDialog({
  open,
  onOpenChange,
  mode = "student",
  classId: initialClassId,
  classes,
  className,
  onShared,
  onOpenExisting,
}: ShareSlidesDialogProps) {
  const startStudent = useServerFn(startSharedSlideUpload);
  const finishStudent = useServerFn(finishSharedSlideUpload);
  const startAdmin = useServerFn(adminStartSharedSlideUpload);
  const finishAdmin = useServerFn(adminFinishSharedSlideUpload);
  const start = mode === "admin" ? startAdmin : startStudent;
  const finish = mode === "admin" ? finishAdmin : finishStudent;

  const [classId, setClassId] = useState(initialClassId ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [lectureDate, setLectureDate] = useState("");
  const [rights, setRights] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>({ name: "form" });
  const [lowText, setLowText] = useState(false);
  const prepared = useRef<Prepared | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const progress = useUploadProgress();

  // Fresh form each time it opens.
  useEffect(() => {
    if (!open) return;
    setClassId(initialClassId ?? "");
    setFile(null);
    setTitle("");
    setLectureDate("");
    setRights(false);
    setError(null);
    setStep({ name: "form" });
    setLowText(false);
    prepared.current = null;
  }, [open, initialClassId]);

  const busy = step.name === "checking" || step.name === "uploading";

  async function pick(next: File | undefined) {
    setError(null);
    prepared.current = null;
    setLowText(false);
    if (!next) return;
    const type = await slideFileType(next);
    if (!type) {
      setFile(null);
      setError("Choose a PDF or PowerPoint (.pptx) file.");
      return;
    }
    if (next.size > SHARED_SLIDE_MAX_BYTES) {
      setFile(null);
      setError(
        `This file is ${(next.size / 1024 / 1024).toFixed(0)} MB. Slides can be up to 50 MB.`,
      );
      return;
    }
    setFile(next);
    setTitle((t) => t || titleFromFileName(next.name));
  }

  /** Hash and fingerprint the file (once per picked file). */
  async function prepare(): Promise<Prepared> {
    if (prepared.current && prepared.current.file === file) return prepared.current;
    const f = file!;
    const contentType = (await slideFileType(f))!;
    setStep({ name: "checking", label: "Checking for duplicates…" });
    const { extractDeckText } = await import("@/lib/slide-text");
    const [sha256, text] = await Promise.all([sha256Hex(f), extractDeckText(f, contentType)]);
    const fp = fingerprintPages(text.pages);
    const fingerprint = isLowText(fp) ? null : fp;
    prepared.current = { file: f, contentType, sha256, fingerprint, pageCount: text.pageCount };
    setLowText(!fingerprint);
    return prepared.current;
  }

  async function share(acknowledgeSimilar: boolean) {
    setError(null);
    if (!classId) return setError("Choose a class.");
    if (!file) return setError("Choose a PDF or PowerPoint (.pptx) file.");
    if (!rights) return setError("Confirm you have the right to share these slides.");
    const cleanTitle = title.trim().slice(0, SHARED_TITLE_MAX);
    if (!cleanTitle) return setError("Add a title.");
    let uploading = false;
    try {
      const p = await prepare();
      setStep({ name: "checking", label: "Checking for duplicates…" });
      const slot = await start({
        data: {
          classId,
          sha256: p.sha256,
          sizeBytes: p.file.size,
          contentType: p.contentType,
          fingerprint: p.fingerprint,
          acknowledgeSimilar,
        },
      });
      if (slot.kind !== "ready") return setStep({ name: slot.kind, match: slot.match });

      setStep({ name: "uploading" });
      uploading = true;
      progress.start(p.file.size);
      const { error: uploadError } = await supabase.storage
        .from(SHARED_BUCKET)
        .uploadToSignedUrl(slot.path, slot.token, new Blob([p.file], { type: p.contentType }), {
          contentType: p.contentType,
        });
      if (uploadError) throw uploadError;
      progress.saving();
      const result = await finish({
        data: {
          classId,
          path: slot.path,
          sha256: p.sha256,
          contentType: p.contentType,
          fileName: p.file.name.slice(0, 255),
          title: cleanTitle,
          lectureDate: lectureDate || null,
          fingerprint: p.fingerprint,
          pageCount: p.pageCount,
          acknowledgeSimilar,
        },
      });
      if (result.kind !== "shared") {
        progress.fail();
        return setStep({ name: result.kind, match: result.match });
      }
      progress.done();
      setStep({ name: "done", id: result.id });
      onShared?.(result.id, classId);
    } catch (err) {
      if (uploading) progress.fail();
      setStep({ name: "form" });
      setError(friendlyError(err, "Could not share the slides. Please try again."));
    }
  }

  const match = "match" in step ? step.match : null;

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent
        className={cn("max-h-[92dvh] overflow-y-auto sm:max-w-lg", className)}
        data-testid="share-slides-dialog"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            Share slides with class
          </DialogTitle>
          <DialogDescription>
            {mode === "admin"
              ? "Students of the class see these slides on their class page, shared by LectureLoop."
              : "Everyone in this class will see these slides on their class page. Your name isn't shown to classmates."}
          </DialogDescription>
        </DialogHeader>

        {step.name === "done" ? (
          <div className="space-y-3" data-testid="share-done">
            <p className="flex items-center gap-2 text-sm font-medium">
              <CheckCircle2 className="h-5 w-5 text-green-600 dark:text-green-400" />
              Shared with the class.
            </p>
            {lowText && <LowTextNote />}
          </div>
        ) : step.name === "exact" || step.name === "content_block" ? (
          <div
            role="alert"
            className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm"
            data-testid={
              step.name === "exact" ? "share-exact-duplicate" : "share-content-duplicate"
            }
          >
            <p className="flex items-start gap-2 font-medium">
              <Copy className="mt-0.5 h-4 w-4 shrink-0" />
              {step.name === "exact" ? (
                <span>
                  These slides are already shared in this class: {match!.title}, shared{" "}
                  {shortDate(match!.createdAt)}
                </span>
              ) : (
                <span>
                  These slides match {match!.title} ({match!.percent}% match), shared{" "}
                  {shortDate(match!.createdAt)}. They can't be shared again.
                </span>
              )}
            </p>
          </div>
        ) : step.name === "content_warn" ? (
          <div
            role="alert"
            className="rounded-lg border border-amber-400/60 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-100"
            data-testid="share-similar-warning"
          >
            <p className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Looks similar to {match!.title} ({match!.percent}% match) — is this an updated
                version?
              </span>
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {mode === "admin" && classes && (
              <div className="space-y-1.5">
                <Label htmlFor="share-class">Class</Label>
                <Select value={classId} onValueChange={setClassId} disabled={busy}>
                  <SelectTrigger id="share-class" data-testid="share-class-select">
                    <SelectValue placeholder="Choose a class" />
                  </SelectTrigger>
                  <SelectContent>
                    {classes.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Slides (PDF or PowerPoint, up to 50 MB)</Label>
              <input
                ref={inputRef}
                type="file"
                accept=".pdf,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                className="hidden"
                aria-label="Choose slides to share"
                data-testid="share-file-input"
                onChange={(e) => void pick(e.target.files?.[0])}
              />
              <Button
                type="button"
                variant="outline"
                className="w-full justify-start"
                disabled={busy}
                onClick={() => inputRef.current?.click()}
              >
                <FileUp className="mr-2 h-4 w-4" />
                <span className="truncate">{file ? file.name : "Choose a file"}</span>
              </Button>
            </div>
            <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
              <div className="space-y-1.5">
                <Label htmlFor="share-title">Title</Label>
                <Input
                  id="share-title"
                  value={title}
                  maxLength={SHARED_TITLE_MAX}
                  disabled={busy}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Week 3 — Graphs"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="share-date">Lecture date (optional)</Label>
                <Input
                  id="share-date"
                  type="date"
                  value={lectureDate}
                  disabled={busy}
                  onChange={(e) => setLectureDate(e.target.value)}
                />
              </div>
            </div>
            <label className="flex items-start gap-2.5 text-sm leading-snug">
              <Checkbox
                checked={rights}
                disabled={busy}
                onCheckedChange={(v) => setRights(v === true)}
                className="mt-0.5"
                data-testid="share-rights"
                aria-label={RIGHTS_CONFIRMATION}
              />
              <span>{RIGHTS_CONFIRMATION}</span>
            </label>
            {step.name === "checking" && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Loader2 className="h-4 w-4 animate-spin" /> {step.label}
              </p>
            )}
            {step.name === "uploading" && (
              <div className="space-y-1.5" role="status" data-testid="share-uploading">
                <p className="text-sm text-muted-foreground">
                  Uploading…{" "}
                  {progress.state.phase === "uploading" ? `${progress.state.percent}%` : ""}
                </p>
                <Progress
                  value={
                    progress.state.phase === "uploading"
                      ? progress.state.percent
                      : progress.state.phase === "done"
                        ? 100
                        : 0
                  }
                  aria-label="Upload progress"
                />
              </div>
            )}
            {lowText && (step.name === "checking" || step.name === "uploading") && <LowTextNote />}
            {error && (
              <p className="text-sm text-destructive" role="alert" data-testid="share-error">
                {error}
              </p>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          {step.name === "done" ? (
            <Button onClick={() => onOpenChange(false)}>Done</Button>
          ) : step.name === "exact" || step.name === "content_block" ? (
            <>
              <Button variant="outline" onClick={() => setStep({ name: "form" })}>
                Choose another file
              </Button>
              {onOpenExisting && (
                <Button
                  onClick={() => {
                    onOpenExisting(match!.id, classId);
                    onOpenChange(false);
                  }}
                >
                  Open it
                </Button>
              )}
            </>
          ) : step.name === "content_warn" ? (
            <>
              <Button variant="outline" onClick={() => setStep({ name: "form" })}>
                Cancel
              </Button>
              <Button onClick={() => void share(true)}>Upload anyway</Button>
            </>
          ) : (
            <>
              <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                disabled={busy || !file || !rights || !title.trim() || !classId}
                onClick={() => void share(false)}
                data-testid="share-submit"
              >
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Share with class
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LowTextNote() {
  return (
    <p
      className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground"
      data-testid="share-low-text-note"
    >
      <Info className="mt-0.5 h-4 w-4 shrink-0" />
      {LOW_TEXT_NOTE}
    </p>
  );
}
