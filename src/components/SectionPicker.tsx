import { useState } from "react";
import { toast } from "sonner";
import { CalendarClock } from "lucide-react";
import type { NyuCourse, NyuSection } from "@/lib/nyu-courses.functions";
import { isManualSection, manualLabel } from "@/lib/manual-schedule";
import {
  courseSlug,
  deleteSection,
  saveSection,
  useMySections,
  useRefreshSections,
  type SavedSection,
} from "@/lib/class-sections";
import { Button } from "@/components/ui/button";
import { cn, friendlyError } from "@/lib/utils";
import { albertLabel, isAlbertSection } from "@/lib/albert-import";
import { NeedsInternet } from "@/components/OfflineStatus";
import { useOnline } from "@/lib/offline/engine";
import { dialogPart, lazyPart } from "@/components/LazyPart";

/**
 * "Section A · T 11a-1:30p" for a saved or listed section, "Your times · Tue, Thu
 * 2:00–3:15 pm" for times the student entered themselves, or "From Albert · Mon 4:55–6:55 pm,
 * Fri 2:45–3:35 pm" for times imported from an Albert class calendar.
 */
export function sectionLabel(s: {
  no?: string;
  sectionNo?: string;
  type?: string;
  scheduleType?: string;
  meets: string;
}) {
  if (isManualSection(s)) return manualLabel(s.meets);
  if (isAlbertSection(s)) return albertLabel(s.meets);
  const no = s.no ?? s.sectionNo ?? "";
  return `Section ${no}${s.meets ? ` · ${s.meets}` : ""}`;
}

/** The picker itself is loaded when it's needed (or shortly after the page is ready). */
const SectionPickerDialog = lazyPart(
  () => import("@/components/SectionPickerDialog").then((m) => m.SectionPickerDialog),
  dialogPart(
    (p) => p.open,
    (p) => p.onOpenChange(false),
  ),
);

/** The picker for an enrolled class ("Class times" in the class options); saves straight away. */
export function ClassSectionPicker({
  classId,
  code,
  subject,
  termLabel,
  open,
  onOpenChange,
}: {
  classId: string;
  code: string;
  subject: string;
  termLabel?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { data: saved } = useMySections();
  const refresh = useRefreshSections();
  const current: SavedSection | undefined = saved?.get(classId);

  async function onPick(section: NyuSection | null) {
    try {
      if (section) await saveSection(classId, section);
      else await deleteSection(classId);
      refresh();
      toast.success(
        !section
          ? isManualSection(current)
            ? `Cleared your class times for ${subject}`
            : `Section cleared for ${subject}`
          : isManualSection(section)
            ? `Saved your class times for ${subject}`
            : `Saved section ${section.no} for ${subject}`,
      );
    } catch (err) {
      toast.error(friendlyError(err, "Could not save your section"));
      throw err;
    }
  }

  return (
    <SectionPickerDialog
      open={open}
      onOpenChange={onOpenChange}
      code={code}
      title={subject}
      termId={current?.term ?? null}
      termLabel={termLabel ?? null}
      selectedNo={current && !isManualSection(current) ? current.sectionNo : null}
      manual={current && isManualSection(current) ? current : null}
      onPick={onPick}
    />
  );
}

/** A button that shows an enrolled class's section and opens the picker for it. */
export function ClassSectionButton({
  classId,
  code,
  subject,
  termLabel,
  className,
  tone = "default",
}: {
  classId: string;
  code: string;
  subject: string;
  termLabel?: string | null;
  className?: string;
  tone?: "default" | "quiet";
}) {
  const [open, setOpen] = useState(false);
  const offline = !useOnline();
  const { data: saved } = useMySections();
  const current: SavedSection | undefined = saved?.get(classId);
  return (
    <>
      <NeedsInternet offline={offline}>
        <Button
          type="button"
          disabled={offline}
          variant={tone === "quiet" ? "ghost" : "outline"}
          size="sm"
          className={cn("h-8 max-w-full gap-1.5", className)}
          aria-label={
            current
              ? `Change your section of ${subject} (now ${sectionLabel(current)})`
              : `Set your section of ${subject}`
          }
          data-testid={`section-button-${classId}`}
          onClick={() => setOpen(true)}
        >
          <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{current ? sectionLabel(current) : "Set your section"}</span>
        </Button>
      </NeedsInternet>
      <ClassSectionPicker
        classId={classId}
        code={code}
        subject={subject}
        termLabel={termLabel ?? null}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}

/** For a course about to be added: picks a section to save once the class is added. */
export function PendingSectionButton({
  course,
  termId,
  value,
  onChange,
}: {
  course: NyuCourse;
  termId: string;
  value: NyuSection | null;
  onChange: (section: NyuSection | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const offline = !useOnline();
  return (
    <>
      <NeedsInternet offline={offline}>
        <Button
          type="button"
          disabled={offline}
          variant="outline"
          size="sm"
          className="h-8 max-w-full gap-1.5"
          aria-label={
            value
              ? `Change section of ${course.code} (now ${sectionLabel(value)})`
              : `Choose your section of ${course.code} (optional)`
          }
          data-testid={`pending-section-${courseSlug(course.code)}`}
          onClick={() => setOpen(true)}
        >
          <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{value ? sectionLabel(value) : "Choose section"}</span>
        </Button>
      </NeedsInternet>
      <SectionPickerDialog
        open={open}
        onOpenChange={setOpen}
        code={course.code}
        title={course.title}
        termId={value?.term ?? termId}
        selectedNo={value && !isManualSection(value) ? value.no : null}
        manual={value && isManualSection(value) ? value : null}
        onPick={onChange}
      />
    </>
  );
}

/** In the subjects form: an optional section choice for each course about to be added. */
export function PendingSectionsList({
  courses,
  termId,
  value,
  onChange,
}: {
  courses: NyuCourse[];
  termId: string;
  value: Record<string, NyuSection>;
  onChange: (code: string, section: NyuSection | null) => void;
}) {
  if (!courses.length || !termId) return null;
  return (
    <div className="mt-3 space-y-1.5" data-testid="pending-sections">
      <p className="text-xs text-muted-foreground">
        Optional: choose your section (or enter your class times) so the home page can count down to
        your next lecture.
      </p>
      <ul className="divide-y rounded-lg border">
        {courses.map((c) => (
          <li key={c.code} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2">
            <span className="min-w-0 flex-1 truncate text-sm">
              <span className="font-mono text-xs">{c.code}</span> · {c.title}
            </span>
            <PendingSectionButton
              course={c}
              termId={termId}
              value={value[c.code] ?? null}
              onChange={(s) => onChange(c.code, s)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
