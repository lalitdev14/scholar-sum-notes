import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { Loader2, Users } from "lucide-react";
import { getClassRoster, type RosterStudent } from "@/lib/admin-classes.functions";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { friendlyError } from "@/lib/utils";

const PAGE_SIZE = 50;

export type RosterTarget = { id: string; subject: string; code: string; enrolled: number };

/** Admin: students enrolled in one class. A dialog on desktop, a sheet on phones (AC-1). */
export function ClassRosterPanel({
  target,
  onClose,
}: {
  target: RosterTarget | null;
  onClose: () => void;
}) {
  const isMobile = useIsMobile();
  const open = Boolean(target);
  const title = target ? `Students in ${target.subject}` : "Students";
  const description = target
    ? `${target.code} · ${target.enrolled} enrolled. Note contents stay private; only counts are shown.`
    : "";
  const body = target ? <RosterBody key={target.id} classId={target.id} /> : null;

  if (isMobile) {
    return (
      <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
        <SheetContent
          side="bottom"
          data-testid="roster-panel"
          className="flex max-h-[90dvh] flex-col gap-3 overflow-hidden rounded-t-2xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
        >
          <SheetHeader className="text-left">
            <SheetTitle className="pr-8">{title}</SheetTitle>
            <SheetDescription>{description}</SheetDescription>
          </SheetHeader>
          {body}
        </SheetContent>
      </Sheet>
    );
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        data-testid="roster-panel"
        className="flex max-h-[85dvh] max-w-3xl flex-col gap-3 overflow-hidden"
      >
        <DialogHeader>
          <DialogTitle className="pr-8">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  );
}

function RosterBody({ classId }: { classId: string }) {
  const fetchRoster = useServerFn(getClassRoster);
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE_SIZE);
  const { data, isPending, error } = useQuery({
    queryKey: ["admin-class-roster", classId],
    queryFn: () => fetchRoster({ data: { classId } }),
    retry: 1,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = data?.students ?? [];
    if (!q) return list;
    return list.filter((s) =>
      `${s.name} ${s.email} ${s.university ?? ""}`.toLowerCase().includes(q),
    );
  }, [data, search]);

  if (isPending)
    return (
      <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading students…
      </p>
    );
  if (error)
    return (
      <p className="py-6 text-sm text-destructive" role="alert">
        {friendlyError(error, "Could not load the students. Please try again.")}
      </p>
    );

  const total = data?.students.length ?? 0;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {total > 0 && (
        <Input
          placeholder="Search name, email or university"
          aria-label="Search students"
          data-testid="roster-search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setShown(PAGE_SIZE);
          }}
        />
      )}
      {data && data.hidden > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="roster-hidden">
          {data.hidden} student{data.hidden === 1 ? "" : "s"} from other universities{" "}
          {data.hidden === 1 ? "is" : "are"} enrolled but not shown.
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-testid="roster-list">
        {total === 0 ? (
          <p
            className="flex items-center gap-2 py-6 text-sm text-muted-foreground"
            data-testid="roster-empty"
          >
            <Users className="h-4 w-4" /> No students enrolled
          </p>
        ) : filtered.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">No students match this search.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {filtered.slice(0, shown).map((s) => (
              <RosterRow key={s.id} student={s} />
            ))}
          </ul>
        )}
        {filtered.length > shown && (
          <div className="flex justify-center pt-3">
            <Button
              variant="outline"
              size="sm"
              data-testid="roster-more"
              onClick={() => setShown((n) => n + PAGE_SIZE)}
            >
              Show more ({filtered.length - shown} left)
            </Button>
          </div>
        )}
      </div>
      {total > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="roster-count">
          Showing {Math.min(shown, filtered.length)} of {filtered.length}
          {filtered.length !== total ? ` (${total} in class)` : ""}
        </p>
      )}
    </div>
  );
}

function RosterRow({ student: s }: { student: RosterStudent }) {
  return (
    <li
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-3 py-2.5"
      data-testid="roster-row"
    >
      <div className="min-w-0">
        <p className="truncate font-medium">{s.name || s.email || "Unnamed student"}</p>
        <p className="truncate text-sm text-muted-foreground">{s.email || "No email"}</p>
        <p className="truncate text-xs text-muted-foreground">
          {s.university ?? "No university"} · Joined {new Date(s.joined_at).toLocaleDateString()}
        </p>
      </div>
      <Badge variant={s.notes ? "secondary" : "outline"} className="shrink-0">
        {s.notes ? `${s.notes} note${s.notes === 1 ? "" : "s"}` : "No notes"}
      </Badge>
    </li>
  );
}
