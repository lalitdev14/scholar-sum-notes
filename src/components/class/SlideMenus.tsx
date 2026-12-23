import {
  Bookmark,
  ChevronDown,
  ExternalLink,
  FileUp,
  Flag,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UploadProgressIcon, type UploadProgressState } from "@/components/UploadProgress";
import { MENU_ROW, MenuHint, useMenuAction } from "@/components/class/menu-action";
import type { SlideViewerInfo } from "@/components/LectureSlideViewer";
import { cn } from "@/lib/utils";

/** "Add slides": upload a deck for yourself, or share the professor's with the class. */
export function AddSlidesMenu({
  upload,
  uploading,
  offline,
  onUpload,
  onShare,
}: {
  upload: UploadProgressState;
  uploading: boolean;
  offline: boolean;
  onUpload: () => void;
  onShare: () => void;
}) {
  const menu = useMenuAction();
  const label = uploading
    ? `Uploading… ${upload.phase === "uploading" ? `${upload.percent}%` : ""}`.trim()
    : upload.phase === "done"
      ? "Uploaded"
      : "Add slides";
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          ref={menu.triggerRef}
          variant="outline"
          size="sm"
          className="shrink-0 gap-1.5 px-2.5 max-lg:h-10"
          disabled={uploading}
          data-testid="add-slides"
        >
          {upload.phase === "idle" ? <Plus /> : <UploadProgressIcon state={upload} />}
          {label}
          <ChevronDown className="-mr-0.5 text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72" {...menu.contentProps}>
        {/* Not deferred: browsers only open the file window straight from the click. */}
        <DropdownMenuItem className={MENU_ROW} onSelect={onUpload} data-testid="upload-slides">
          <FileUp />
          <span className="flex flex-col">
            Upload for me
            <span className="text-xs text-muted-foreground">
              PDF or PowerPoint, only you see it
            </span>
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem
          className={MENU_ROW}
          disabled={offline}
          onSelect={menu.run(onShare)}
          data-testid="share-with-class"
        >
          <Users />
          <span className="flex flex-col">
            Share with class
            <span className="text-xs text-muted-foreground">
              {offline ? "Needs internet" : "The professor's slides, for everyone here"}
            </span>
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** What the deck menu can do; an action that is left out doesn't apply to this deck. */
type SlideOptionsProps = {
  /** Page tools of the open deck, once it is on screen. */
  viewer: SlideViewerInfo | null;
  /** Who shared it, for a class deck. */
  sharedBy?: string | undefined;
  rename?: { run: () => void; off?: string | undefined } | undefined;
  report?: { run: () => void; off?: string | undefined } | undefined;
  remove?: { run: () => void; label: string; off?: string | undefined; busy: boolean } | undefined;
  className?: string;
};

/** "Slide options": rename, open full size, bookmarks, and delete, remove or report. */
export function SlideOptionsMenu({
  viewer,
  sharedBy,
  rename,
  report,
  remove,
  className,
}: SlideOptionsProps) {
  const menu = useMenuAction();
  const bookmarks = viewer?.bookmarks;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          ref={menu.triggerRef}
          variant="ghost"
          size="icon"
          className={cn(
            "h-8 w-8 shrink-0 text-muted-foreground max-lg:h-10 max-lg:w-10",
            className,
          )}
          aria-label="Slide options"
          title="Slide options"
          data-testid="slide-options"
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64" {...menu.contentProps}>
        {sharedBy && (
          <DropdownMenuLabel
            className="text-xs font-normal text-muted-foreground"
            data-testid="shared-by"
          >
            {sharedBy}
          </DropdownMenuLabel>
        )}
        {rename && (
          <DropdownMenuItem
            className={MENU_ROW}
            disabled={Boolean(rename.off)}
            onSelect={menu.run(rename.run)}
          >
            <Pencil /> Rename slides
            {rename.off && <MenuHint>{rename.off}</MenuHint>}
          </DropdownMenuItem>
        )}
        {viewer?.url && (
          <DropdownMenuItem className={MENU_ROW} asChild>
            <a href={viewer.url} target="_blank" rel="noreferrer">
              <ExternalLink /> Open full size
            </a>
          </DropdownMenuItem>
        )}
        {viewer && bookmarks !== undefined && bookmarks !== null && (
          <DropdownMenuItem
            className={MENU_ROW}
            onSelect={menu.run(viewer.showBookmarks)}
            data-testid="slide-bookmarks-open"
          >
            <Bookmark /> Bookmarks
            <MenuHint>{bookmarks}</MenuHint>
          </DropdownMenuItem>
        )}
        {report && (
          <DropdownMenuItem
            className={MENU_ROW}
            disabled={Boolean(report.off)}
            onSelect={menu.run(report.run)}
          >
            <Flag /> Report these slides
            {report.off && <MenuHint>{report.off}</MenuHint>}
          </DropdownMenuItem>
        )}
        {remove && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className={cn(MENU_ROW, "text-destructive focus:text-destructive")}
              disabled={remove.busy || Boolean(remove.off)}
              onSelect={menu.run(remove.run)}
              data-testid="slides-remove"
            >
              <Trash2 /> {remove.label}
              {remove.off && <MenuHint>{remove.off}</MenuHint>}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
