import { useState } from "react";
import { CalendarClock, CheckCircle2, MoreHorizontal, Newspaper, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ClassSectionPicker, sectionLabel } from "@/components/SectionPicker";
import { MarkClassDoneDialog, useClassDone } from "@/components/ClassDoneDialog";
import { useNewsHidden } from "@/components/NewsBanner";
import { MENU_ROW, MenuHint, useMenuAction } from "@/components/class/menu-action";
import { useMySections } from "@/lib/class-sections";
import { useOnline } from "@/lib/offline/engine";

/** "Class options" next to the class name: class times, class done / undo, and show news. */
export function ClassOptionsMenu({
  classId,
  code,
  subject,
  term,
}: {
  classId: string;
  code: string;
  subject: string;
  term: string | null;
}) {
  const menu = useMenuAction();
  const offline = !useOnline();
  const { data: sections } = useMySections();
  const section = sections?.get(classId);
  const done = useClassDone(classId, subject);
  const [newsHidden, setNewsHidden] = useNewsHidden(classId);
  const [timesOpen, setTimesOpen] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            ref={menu.triggerRef}
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0 text-muted-foreground max-lg:h-10 max-lg:w-10"
            aria-label="Class options"
            title="Class options"
            data-testid="class-options"
            data-tour="class-options"
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72" {...menu.contentProps}>
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
            {[code, term].filter(Boolean).join(" · ") || subject}
          </DropdownMenuLabel>
          <DropdownMenuItem
            className={MENU_ROW}
            disabled={offline}
            onSelect={menu.run(() => setTimesOpen(true))}
            data-testid={`section-button-${classId}`}
          >
            <CalendarClock />
            <span className="flex min-w-0 flex-col">
              {section ? "Change class times" : "Set class times"}
              {section && (
                <span className="truncate text-xs text-muted-foreground">
                  {sectionLabel(section)}
                </span>
              )}
            </span>
            {offline && <MenuHint>Needs internet</MenuHint>}
          </DropdownMenuItem>
          {done.on ? (
            <DropdownMenuItem
              className={MENU_ROW}
              disabled={done.busy}
              onSelect={done.undo}
              data-testid="class-done-undo"
            >
              <Undo2 /> Undo class done
              <MenuHint>{done.label}</MenuHint>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              className={MENU_ROW}
              onSelect={menu.run(() => setDoneOpen(true))}
              data-testid="class-done-open"
            >
              <CheckCircle2 /> My final for this class is done
            </DropdownMenuItem>
          )}
          {newsHidden && (
            <DropdownMenuItem
              className={MENU_ROW}
              onSelect={() => setNewsHidden(false)}
              data-testid="news-show"
            >
              <Newspaper /> Show topic news
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ClassSectionPicker
        classId={classId}
        code={code}
        subject={subject}
        termLabel={term}
        open={timesOpen}
        onOpenChange={setTimesOpen}
      />
      <MarkClassDoneDialog
        open={doneOpen}
        onOpenChange={setDoneOpen}
        classId={classId}
        subject={subject}
      />
    </>
  );
}
