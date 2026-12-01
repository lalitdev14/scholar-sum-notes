import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, CalendarDays, FileUp, Loader2, MapPin } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  getNyuTerms,
  searchNyuCourses,
  type NyuCourse,
  type NyuTerm,
} from "@/lib/nyu-courses.functions";
import {
  NO_CLASSES_MESSAGE,
  buildAlbertSection,
  checkIcsFile,
  isValidCourseCode,
  matchExistingClass,
  meetingLines,
  pickNyuMatch,
  preferredLevel,
  pickTerm,
  rankResults,
  readAlbertCalendar,
  shortDate,
  termLabelFor,
  type AlbertCourse,
} from "@/lib/albert-import";
import { CLASS_SECTIONS_KEY, saveSection } from "@/lib/class-sections";
import { addCourseWithId } from "@/lib/class-enroll";
import { schoolById } from "@/lib/nyu-schools";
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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NeedsInternet } from "@/components/OfflineStatus";
import { useOnline } from "@/lib/offline/engine";
import { cn, friendlyError } from "@/lib/utils";

/** Query keys of the home page and dashboard class lists, refreshed after an import. */
const CLASS_LIST_KEYS = [["welcome-home"], ["my-enrollments"], ["classes"]];

type MyClass = { id: string; subject: string; code: string };

/**
 * What to do with one course of the file, as a Select value: "existing:<class id>",
 * "nyu:<course code>", "code" (type the course code) or "skip".
 */
type ChoiceValue = string;

export const ALBERT_HINT = "In Albert: Student Center → Class Calendar → Download (.ics).";

async function loadMyClasses(): Promise<{ userId: string | null; classes: MyClass[] }> {
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth.user?.id ?? null;
  if (!userId) return { userId, classes: [] };
  const { data: enrollments, error } = await supabase
    .from("enrollments")
    .select("class_id")
    .eq("user_id", userId);
  if (error) throw error;
  const ids = (enrollments ?? []).map((e) => e.class_id);
  if (!ids.length) return { userId, classes: [] };
  const { data: classes, error: classesError } = await supabase
    .from("classes")
    .select("id, subject, code")
    .in("id", ids)
    .is("deleted_at", null);
  if (classesError) throw classesError;
  return {
    userId,
    classes: (classes ?? []).map((c) => ({ id: c.id, subject: c.subject, code: c.code ?? "" })),
  };
}

/**
 * "Import from Albert (.ics)": the student picks or drops their Albert Class Calendar file; it
 * is read in the browser (never uploaded), each course is matched to one of their classes or an
 * NYU course, and Import enrols them and saves each class's times, rooms and skipped dates.
 */
export function AlbertImportDialog({
  open,
  onOpenChange,
  onImported,
  returnFocusTo,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after a successful import (before the dialog closes). */
  onImported?: (() => void) | undefined;
  /** Element to focus when the dialog closes (the button that opened it), if still shown. */
  returnFocusTo?: RefObject<HTMLElement | null> | undefined;
}) {
  const queryClient = useQueryClient();
  const fetchTerms = useServerFn(getNyuTerms);
  const fetchCourses = useServerFn(searchNyuCourses);
  const baseId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [fileName, setFileName] = useState("");
  const [calendar, setCalendar] = useState<{ name: string; courses: AlbertCourse[] } | null>(null);
  const [overrides, setOverrides] = useState<Record<number, ChoiceValue>>({});
  const [codes, setCodes] = useState<Record<number, string>>({});
  const [importing, setImporting] = useState(false);
  const [school, setSchool] = useState<string | null>(null);
  const [program, setProgram] = useState<string | null>(null);

  // A fresh start each time it opens.
  useEffect(() => {
    if (!open) return;
    setDragging(false);
    setError(null);
    setReading(false);
    setFileName("");
    setCalendar(null);
    setOverrides({});
    setCodes({});
    let cancelled = false;
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        const meta = data.session?.user?.user_metadata as Record<string, unknown> | undefined;
        const id = typeof meta?.["nyu_school"] === "string" ? meta["nyu_school"] : null;
        const p = typeof meta?.["nyu_program"] === "string" ? meta["nyu_program"] : null;
        if (cancelled) return;
        setSchool(schoolById(id)?.id ?? null);
        setProgram(p);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open]);

  const mine = useQuery({
    queryKey: ["albert-import-classes"],
    enabled: open,
    staleTime: 30 * 1000,
    retry: 1,
    queryFn: loadMyClasses,
  });
  const termsQuery = useQuery({
    queryKey: ["nyu-terms"],
    enabled: open && !!calendar,
    staleTime: 60 * 60 * 1000,
    retry: 1,
    queryFn: async (): Promise<NyuTerm[]> => (await fetchTerms()).terms,
  });

  const courses = useMemo(() => calendar?.courses ?? [], [calendar]);
  const term = calendar ? pickTerm(termsQuery.data, calendar.name, courses) : null;
  const termLabel =
    term?.label ??
    (calendar
      ? (termLabelFor(
          calendar.name,
          courses
            .map((c) => c.startDate)
            .filter((d): d is string => !!d)
            .sort()[0] ?? null,
        ) ?? "")
      : "");

  const searches = useQueries({
    queries: courses.map((c) => ({
      queryKey: ["nyu-search", term?.id ?? "", c.title.trim().slice(0, 80).toLowerCase()],
      enabled: open && !!term && c.title.trim().length >= 2,
      staleTime: 10 * 60 * 1000,
      retry: false,
      queryFn: async (): Promise<NyuCourse[]> =>
        (await fetchCourses({ data: { q: c.title.trim().slice(0, 80), term: term!.id } })).courses,
    })),
  });

  const myClasses = mine.data?.classes ?? [];
  /** Graduate or undergraduate courses first: from the file name, else the saved program. */
  const level = preferredLevel(fileName, program);

  /** Per course: the existing class, ranked results, the suggested choice, and lookup state. */
  const rows = courses.map((course, i) => {
    const existing = matchExistingClass(course.title, myClasses);
    const search = searches[i];
    const results = rankResults(search?.data ?? [], school, level);
    const searchFailed = !!search?.isError || termsQuery.isError;
    const searching =
      !searchFailed && course.title.trim().length >= 2 && (!term || !!search?.isPending);
    const top = pickNyuMatch(search?.data ?? [], course.title, school, level);
    const suggested: ChoiceValue | null = existing
      ? `existing:${existing.id}`
      : top
        ? `nyu:${top.code}`
        : searching
          ? null
          : "code";
    const value = overrides[i] ?? suggested;
    return { course, existing, results, searchFailed, searching, value };
  });

  async function readFile(file: File | undefined | null) {
    if (!file) return;
    setError(null);
    const problem = checkIcsFile(file);
    if (problem) {
      setError(problem);
      return;
    }
    setReading(true);
    try {
      const text = await file.text();
      const parsed = readAlbertCalendar(text);
      if (!parsed.courses.length) {
        setError(NO_CLASSES_MESSAGE);
        return;
      }
      setFileName(file.name);
      setOverrides({});
      setCodes({});
      setCalendar(parsed);
    } catch {
      setError(NO_CLASSES_MESSAGE);
    } finally {
      setReading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  const chosen = rows.filter((r) => r.value && r.value !== "skip");
  const missingCode = rows.some((r, i) => r.value === "code" && !isValidCourseCode(codes[i] ?? ""));
  const stillMatching = rows.some((r) => r.value === null);
  const canImport =
    !!calendar &&
    !importing &&
    !mine.isPending &&
    !stillMatching &&
    !missingCode &&
    chosen.length > 0;

  async function runImport() {
    if (!canImport) return;
    setImporting(true);
    let imported = 0;
    let failed = 0;
    try {
      const userId = mine.data?.userId ?? (await supabase.auth.getUser()).data.user?.id;
      if (!userId) throw new Error("Please sign in again.");
      const { data: profile } = await supabase
        .from("profiles")
        .select("university_id")
        .eq("id", userId)
        .maybeSingle();
      const universityId = profile?.university_id ?? null;
      for (const [i, r] of rows.entries()) {
        if (!r.value || r.value === "skip") continue;
        try {
          let classId: string | null = null;
          if (r.value.startsWith("existing:")) classId = r.value.slice("existing:".length);
          else {
            const course: NyuCourse | undefined =
              r.value === "code"
                ? {
                    code: (codes[i] ?? "").trim().replace(/\s+/g, " ").toUpperCase(),
                    title: r.course.title,
                    instructor: "",
                  }
                : r.results.find((c) => `nyu:${c.code}` === r.value);
            if (!course) throw new Error("No course chosen");
            const known = myClasses.find(
              (c) => c.code.trim().toLowerCase() === course.code.trim().toLowerCase(),
            );
            classId =
              known?.id ?? (await addCourseWithId(course, termLabel, userId, universityId)).classId;
          }
          if (!classId) throw new Error("Class not found");
          await saveSection(classId, buildAlbertSection(r.course, term?.id ?? ""));
          imported++;
        } catch (err) {
          console.error("[albert-import] could not import", r.course.title, err);
          failed++;
        }
      }
      for (const queryKey of [
        ...CLASS_LIST_KEYS,
        [...CLASS_SECTIONS_KEY],
        ["albert-import-classes"],
      ])
        void queryClient.invalidateQueries({ queryKey });
      if (imported) {
        const text = `Imported ${imported} class${imported === 1 ? "" : "es"}`;
        if (failed) toast.warning(`${text} · ${failed} couldn't be imported`);
        else toast.success(text);
        onImported?.();
        onOpenChange(false);
      } else {
        toast.error("Couldn't import your classes. Please try again.");
      }
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't import your classes"));
    } finally {
      setImporting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !importing && onOpenChange(o)}>
      <DialogContent
        className="flex max-h-[92dvh] flex-col gap-4 overflow-hidden sm:max-w-xl"
        data-testid="albert-import-dialog"
        data-stage={calendar ? "preview" : "upload"}
        data-level={level ?? "none"}
        onCloseAutoFocus={(e) => {
          // Back to the button that opened the import (Esc, Cancel or ×), when still on screen.
          const el = returnFocusTo?.current;
          if (el?.isConnected) {
            e.preventDefault();
            el.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Import from Albert (.ics)</DialogTitle>
          <DialogDescription>
            Upload your NYU Albert class calendar to set up all your classes, times and rooms at
            once. {ALBERT_HINT}
          </DialogDescription>
        </DialogHeader>

        <div className="-mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1">
          <div
            className={cn(
              "rounded-xl border-2 border-dashed p-4 text-center transition-colors",
              dragging ? "border-primary bg-primary/5" : "border-border",
            )}
            data-testid="albert-dropzone"
            data-dragging={dragging || undefined}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void readFile(e.dataTransfer.files?.[0]);
            }}
          >
            <FileUp className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden="true" />
            <p className="mt-2 text-sm">
              {fileName ? (
                <>
                  <span className="font-medium" data-testid="albert-file-name">
                    {fileName}
                  </span>{" "}
                  — drop another file to replace it, or
                </>
              ) : (
                "Drag your .ics file here, or"
              )}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2"
              disabled={reading || importing}
              onClick={() => fileInput.current?.click()}
              aria-describedby={`${baseId}-hint`}
              data-testid="albert-choose-file"
            >
              {reading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {fileName ? "Choose another file" : "Choose file"}
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept=".ics,text/calendar"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              data-testid="albert-file-input"
              onChange={(e) => void readFile(e.target.files?.[0])}
            />
            <p id={`${baseId}-hint`} className="mt-2 text-xs text-muted-foreground">
              .ics only, up to 1 MB. The file is read on this device and isn't uploaded — only your
              class times are saved.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="flex gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
              data-testid="albert-error"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>{error}</p>
            </div>
          )}

          {calendar && (
            <section aria-labelledby={`${baseId}-found`} data-testid="albert-preview">
              <h3 id={`${baseId}-found`} className="text-sm font-semibold">
                {courses.length} course{courses.length === 1 ? "" : "s"} found
                {termLabel ? ` · ${termLabel}` : ""}
                {level && (
                  <span className="font-normal text-muted-foreground" data-testid="albert-level">
                    {` · ${level} courses first`}
                  </span>
                )}
              </h3>
              <ul className="mt-2 space-y-3">
                {rows.map((r, i) => (
                  <CourseRow
                    key={`${i}-${r.course.title}`}
                    index={i}
                    baseId={baseId}
                    row={r}
                    code={codes[i] ?? ""}
                    disabled={importing}
                    onChoose={(v) => setOverrides((o) => ({ ...o, [i]: v }))}
                    onCode={(v) => setCodes((c) => ({ ...c, [i]: v.slice(0, 40) }))}
                  />
                ))}
              </ul>
            </section>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="ghost"
            disabled={importing}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          {calendar && (
            <Button
              type="button"
              disabled={!canImport}
              onClick={() => void runImport()}
              data-testid="albert-import-submit"
            >
              {importing && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {stillMatching
                ? "Finding NYU courses…"
                : `Import ${chosen.length} class${chosen.length === 1 ? "" : "es"}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Row = {
  course: AlbertCourse;
  existing: MyClass | null;
  results: NyuCourse[];
  searchFailed: boolean;
  searching: boolean;
  value: ChoiceValue | null;
};

function CourseRow({
  index,
  baseId,
  row,
  code,
  disabled,
  onChoose,
  onCode,
}: {
  index: number;
  baseId: string;
  row: Row;
  code: string;
  disabled: boolean;
  onChoose: (v: ChoiceValue) => void;
  onCode: (v: string) => void;
}) {
  const { course, existing, results, searchFailed, searching, value } = row;
  const selectId = `${baseId}-match-${index}`;
  const codeId = `${baseId}-code-${index}`;
  const skips = course.skipDates.length;
  const nyuChoice = value?.startsWith("nyu:")
    ? results.find((c) => `nyu:${c.code}` === value)
    : undefined;
  const status =
    value === null
      ? "Searching NYU courses…"
      : value === "skip"
        ? "Won't be imported"
        : value.startsWith("existing:")
          ? "Matches your class — its times will be replaced"
          : value === "code"
            ? searchFailed
              ? "NYU class search isn't responding — enter the course code"
              : "Enter the course code"
            : nyuChoice
              ? `Adds ${nyuChoice.code} · ${nyuChoice.title}`
              : "";
  const invalidCode = value === "code" && code.trim() !== "" && !isValidCourseCode(code);
  return (
    <li
      className={cn("rounded-lg border p-3", value === "skip" && "opacity-70")}
      data-testid="albert-course"
      data-choice={value ?? "pending"}
    >
      <p className="text-sm font-semibold leading-snug" data-testid="albert-course-title">
        {course.title}
      </p>
      <ul className="mt-1 space-y-0.5 text-sm text-muted-foreground" aria-label="Meetings">
        {meetingLines(course.meetings).map((line) => (
          <li key={line} className="flex items-start gap-1.5" data-testid="albert-meeting">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{line}</span>
          </li>
        ))}
      </ul>
      <p
        className="mt-1 flex items-start gap-1.5 text-xs text-muted-foreground"
        data-testid="albert-course-dates"
      >
        <CalendarDays className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">
          {course.startDate && course.endDate
            ? `${shortDate(course.startDate)} – ${shortDate(course.endDate)}`
            : "Term dates not listed"}
          {" · "}
          <span data-testid="albert-skip-count">
            {skips} skipped date{skips === 1 ? "" : "s"}
          </span>
          {skips > 0 && ` (${course.skipDates.map((d) => shortDate(d)).join(", ")})`}
        </span>
      </p>

      <div className="mt-2.5 space-y-1.5">
        <Label htmlFor={selectId} className="text-xs font-medium">
          Match
        </Label>
        <Select value={value ?? ""} onValueChange={onChoose} disabled={disabled || value === null}>
          <SelectTrigger
            id={selectId}
            className="min-w-0 text-left"
            aria-describedby={`${selectId}-status`}
            data-testid="albert-match"
          >
            <SelectValue placeholder={searching ? "Searching NYU courses…" : "Choose"} />
          </SelectTrigger>
          <SelectContent className="max-h-72 max-w-[calc(100vw-2rem)]">
            {existing && (
              <SelectGroup>
                <SelectLabel>Your classes</SelectLabel>
                <SelectItem value={`existing:${existing.id}`}>
                  {existing.subject}
                  {existing.code ? ` (${existing.code})` : ""}
                </SelectItem>
              </SelectGroup>
            )}
            {results.length > 0 && (
              <SelectGroup>
                <SelectLabel>NYU courses</SelectLabel>
                {results.slice(0, 10).map((c) => (
                  <SelectItem key={c.code} value={`nyu:${c.code}`}>
                    {c.code} · {c.title}
                  </SelectItem>
                ))}
              </SelectGroup>
            )}
            <SelectGroup>
              <SelectLabel>Other</SelectLabel>
              <SelectItem value="code">Enter course code…</SelectItem>
              <SelectItem value="skip">Skip this course</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <p
          id={`${selectId}-status`}
          className="text-xs text-muted-foreground"
          data-testid="albert-match-status"
        >
          {status}
        </p>
        {value === "code" && (
          <div className="space-y-1">
            <Label htmlFor={codeId} className="text-xs font-medium">
              Course code
            </Label>
            <Input
              id={codeId}
              value={code}
              onChange={(e) => onCode(e.target.value)}
              placeholder="e.g. CSCI-GA 1170"
              maxLength={40}
              autoComplete="off"
              disabled={disabled}
              aria-invalid={invalidCode || undefined}
              aria-describedby={invalidCode ? `${codeId}-error` : undefined}
              data-testid="albert-code-input"
            />
            {invalidCode && (
              <p id={`${codeId}-error`} className="text-xs text-destructive">
                Use letters, numbers, spaces, dots or dashes (e.g. CSCI-GA 1170).
              </p>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

/** A button that opens the Albert import, for the subjects dialog, section picker and home. */
export function AlbertImportButton({
  className,
  variant = "outline",
  size = "sm",
  label = "Import from Albert (.ics)",
  style,
  onImported,
  testId = "albert-import-open",
}: {
  className?: string;
  variant?: "outline" | "ghost" | "link" | "secondary" | "default";
  size?: "sm" | "default";
  label?: string;
  style?: React.CSSProperties;
  onImported?: () => void;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  // Matching an Albert schedule needs NYU's class search: not available offline.
  const offline = !useOnline();
  return (
    <>
      <NeedsInternet offline={offline}>
        <Button
          ref={opener}
          type="button"
          variant={variant}
          size={size}
          className={cn("gap-1.5", className)}
          style={style}
          disabled={offline}
          onClick={() => setOpen(true)}
          data-testid={testId}
        >
          <FileUp className="h-4 w-4" aria-hidden="true" />
          {label}
        </Button>
      </NeedsInternet>
      <AlbertImportDialog
        open={open}
        onOpenChange={setOpen}
        onImported={onImported}
        returnFocusTo={opener}
      />
    </>
  );
}
