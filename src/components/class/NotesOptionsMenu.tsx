import type { KeyboardEvent, ReactNode } from "react";
import { Download, History, Loader2, MoreHorizontal, PenLine, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MENU_ROW, MenuHint, useMenuAction } from "@/components/class/menu-action";
import type { NoteHistoryPanelProps } from "@/components/NoteHistoryPanel";
import { useNoteHistory } from "@/hooks/use-note-history";
import type { ExportFormat, ExportPart } from "@/lib/export-notes";
import type { SavePlan } from "@/lib/save-plan";
import { cn } from "@/lib/utils";

const FORMATS = [
  ["docx", "Word"],
  ["pdf", "PDF"],
] as const;

/** Left / right move between the formats of one row (up / down go through all of them). */
function moveAcross(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  const items = [
    ...e.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]:not([data-disabled])"),
  ];
  const to =
    items[items.indexOf(document.activeElement as HTMLElement) + (e.key === "ArrowRight" ? 1 : -1)];
  if (!to) return;
  e.preventDefault();
  to.focus();
}

/** One thing to export, with a small button per format. */
function ExportRow({
  label,
  detail,
  children,
}: {
  label: string;
  detail?: string | undefined;
  children: ReactNode;
}) {
  return (
    <DropdownMenuGroup
      aria-label={label}
      onKeyDown={moveAcross}
      className="flex items-center gap-1 py-0.5 pl-8 text-sm"
    >
      <span className="min-w-0 flex-1 truncate" title={detail}>
        {label}
        {detail && <span className="text-xs text-muted-foreground"> · {detail}</span>}
      </span>
      {children}
    </DropdownMenuGroup>
  );
}

function FormatItem({ children, ...props }: React.ComponentProps<typeof DropdownMenuItem>) {
  return (
    <DropdownMenuItem
      {...props}
      className="min-h-7 min-w-12 justify-center rounded-md bg-muted/70 px-2.5 py-1 text-xs font-medium max-lg:min-h-10 pointer-coarse:min-h-10"
    >
      {children}
    </DropdownMenuItem>
  );
}

/** "Notes options": export, version history, save now and delete. */
export function NotesOptionsMenu({
  history,
  offline,
  hasNotes,
  hasSummary,
  exporting,
  onExport,
  notebookHasInk,
  latestNotebook,
  onExportNotebook,
  onExportLatestNotebook,
  saving,
  savePlan,
  onSave,
  deleting,
  canDelete,
  onDelete,
}: {
  history: Omit<NoteHistoryPanelProps, "open" | "onOpenChange">;
  offline: boolean;
  hasNotes: boolean;
  hasSummary: boolean;
  exporting: boolean;
  onExport: (format: ExportFormat, part: ExportPart) => void;
  notebookHasInk: boolean;
  /** Title of the newest saved notebook, or null when there is none. */
  latestNotebook: string | null;
  onExportNotebook: () => void;
  onExportLatestNotebook: () => void;
  saving: boolean;
  savePlan: SavePlan;
  onSave: () => void;
  deleting: boolean;
  canDelete: boolean;
  onDelete: () => void;
}) {
  const menu = useMenuAction();
  const versions = useNoteHistory(history, menu.triggerRef);
  const busy = exporting || versions.loading || deleting;
  const parts = [
    ["notes", "My notes", hasNotes],
    ["summary", "My AI summary", hasSummary],
    ["both", "Notes + summary", hasNotes && hasSummary],
  ] as const;

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            ref={menu.triggerRef}
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0 text-muted-foreground max-lg:h-10 max-lg:w-10"
            aria-label="Notes options"
            aria-busy={busy}
            title={exporting ? "Exporting…" : deleting ? "Deleting…" : "Notes options"}
            data-testid="notes-options"
            data-tour="notes-options"
          >
            {busy ? (
              <Loader2 className="animate-spin motion-reduce:animate-none" />
            ) : (
              <MoreHorizontal />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-80 max-w-[calc(100vw-1rem)]"
          {...menu.contentProps}
        >
          <DropdownMenuLabel className="flex items-center gap-2 font-medium [&>svg]:size-4">
            <Download /> {exporting ? "Exporting…" : "Export"}
          </DropdownMenuLabel>
          {parts.map(([part, label, ready]) => (
            <ExportRow key={part} label={label}>
              {FORMATS.map(([format, name]) => (
                <FormatItem
                  key={format}
                  aria-label={`${label} as ${name}`}
                  disabled={!ready || exporting}
                  onSelect={() => onExport(format, part)}
                >
                  {name}
                </FormatItem>
              ))}
            </ExportRow>
          ))}
          {!hasSummary && (
            <p className="py-1 pl-8 pr-2 text-xs text-muted-foreground">
              Press "Summarize my notes" to export a summary.
            </p>
          )}
          <DropdownMenuLabel className="mt-1 flex items-center gap-2 font-medium [&>svg]:size-4">
            <PenLine /> Export handwriting
          </DropdownMenuLabel>
          <ExportRow label="Current notebook">
            <FormatItem
              aria-label="Current notebook as PDF"
              disabled={!notebookHasInk}
              onSelect={onExportNotebook}
            >
              PDF
            </FormatItem>
          </ExportRow>
          <ExportRow label="Latest saved notebook" detail={latestNotebook ?? undefined}>
            <FormatItem
              aria-label="Latest saved notebook as PDF"
              disabled={latestNotebook === null}
              onSelect={onExportLatestNotebook}
            >
              PDF
            </FormatItem>
          </ExportRow>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className={MENU_ROW}
            onSelect={menu.run(versions.show)}
            data-testid="note-history-button"
          >
            <History /> Version history
          </DropdownMenuItem>
          <DropdownMenuItem
            className={MENU_ROW}
            disabled={saving || savePlan.disabled}
            onSelect={onSave}
            data-testid="notes-save-now"
          >
            <Save />
            <span className="flex min-w-0 flex-col">
              {saving ? "Saving…" : "Save now"}
              {!saving && savePlan.reason && (
                <span className="text-xs text-muted-foreground">{savePlan.reason}</span>
              )}
            </span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className={cn(MENU_ROW, "text-destructive focus:text-destructive")}
            disabled={offline || deleting || !canDelete}
            onSelect={menu.run(onDelete)}
            data-testid="notes-delete"
          >
            <Trash2 /> {deleting ? "Deleting…" : "Delete notes"}
            {offline && <MenuHint>Needs internet</MenuHint>}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {versions.panel}
    </>
  );
}
