import type { ComponentProps, RefObject } from "react";
import type {
  HandwritingNotebook as Notebook,
  NotebookHandle,
} from "@/components/HandwritingNotebook";
import { dialogPart, lazyPart } from "@/components/LazyPart";
import { loadInPlace } from "@/lib/stale-deploy";

/**
 * The parts of the class page that aren't needed before a student can type: each is its own file,
 * loaded once the page is on screen. They take the same props as the originals.
 * (REQ-2026-12-23-faster-class-page-and-stronger-checks)
 */

/** Handwriting restores its unsaved draft and tells the page about it, so it loads straight away. */
export const HandwritingNotebook = lazyPart<ComponentProps<typeof Notebook>>(
  () => import("@/components/HandwritingNotebook").then((m) => m.HandwritingNotebook),
  {
    placeholder: (
      <div className="flex flex-col gap-3" aria-busy="true">
        <div className="h-12 rounded-lg border border-border bg-background" />
        <div className="grid aspect-[10/7] place-items-center rounded-lg border border-border bg-muted text-sm text-muted-foreground">
          Opening the notebook…
        </div>
      </div>
    ),
  },
);

export const AudioTranscriber = lazyPart(
  () => import("@/components/AudioTranscriber").then((m) => m.AudioTranscriber),
  { placeholder: <div className="mt-3 min-h-60" aria-busy="true" /> },
);

export const RecordingsList = lazyPart(
  () => import("@/components/RecordingsList").then((m) => m.RecordingsList),
  { placeholder: <div className="mt-2 h-5" aria-busy="true" /> },
);

/** Same box and text as the viewer itself while a deck is opening. */
export const LectureSlideViewer = lazyPart(
  () => import("@/components/LectureSlideViewer").then((m) => m.LectureSlideViewer),
  {
    placeholder: (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col" aria-busy="true">
        <div
          className="relative h-[min(60dvh,calc(56vw+10rem))] min-h-[280px] overflow-hidden bg-muted lg:h-auto lg:min-h-[240px] lg:flex-1"
          data-testid="slide-area"
        >
          <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">
            Opening slides…
          </p>
        </div>
        <div className="h-11 shrink-0 border-t border-border max-sm:h-12 pointer-coarse:h-12" />
      </div>
    ),
  },
);

export const NotebookViewer = lazyPart(
  () => import("@/components/NotebookViewer").then((m) => m.NotebookViewer),
  dialogPart(
    (p) => p.open,
    (p) => p.onOpenChange(false),
  ),
);

export const ShareSlidesDialog = lazyPart(
  () => import("@/components/ShareSlidesDialog").then((m) => m.ShareSlidesDialog),
  dialogPart(
    (p) => p.open,
    (p) => p.onOpenChange(false),
  ),
);

export const ReportSlidesDialog = lazyPart(
  () => import("@/components/ReportSlidesDialog").then((m) => m.ReportSlidesDialog),
  dialogPart(
    (p) => p.target !== null,
    (p) => p.onClose(),
  ),
);

export const UpgradeDialog = lazyPart(
  () => import("@/components/UpgradeDialog").then((m) => m.UpgradeDialog),
  dialogPart(
    (p) => p.open,
    (p) => p.onOpenChange(false),
  ),
);

/** The notebook's handle, waiting for its code if a saved page is opened before it has loaded. */
export async function notebookHandle(
  ref: RefObject<NotebookHandle | null>,
): Promise<NotebookHandle | null> {
  if (!ref.current) {
    // A failure is shown in the notebook's place.
    await HandwritingNotebook.preload().catch(() => {});
    // The handle is set when React has rendered it, moments later.
    for (let i = 0; i < 50 && !ref.current; i++) await new Promise((r) => setTimeout(r, 20));
  }
  return ref.current;
}

/** Runs something from the PowerPoint → PDF copy code (the slide viewer uses the same code). */
export function pptxToPdf(use: (m: typeof import("@/lib/pptx-to-pdf")) => void) {
  loadInPlace(() => import("@/lib/pptx-to-pdf")).then(use, () => {
    /* the copy is made the next time the deck is opened */
  });
}
