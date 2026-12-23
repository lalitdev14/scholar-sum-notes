import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Bookmark,
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Loader2,
  Maximize2,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { cn, friendlyError } from "@/lib/utils";
import { useServerFn } from "@tanstack/react-start";
import { slideOverview } from "@/lib/notes.functions";
import { sharedSlideUrl } from "@/lib/shared-slides.functions";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SlideOptionsMenu } from "@/components/class/SlideMenus";
import { registerPreparingSlides, registerSlideCapture } from "@/lib/slide-capture";
import { downloadPdfCopy, ensurePdfCopy, pdfCopyPath } from "@/lib/pptx-to-pdf";
import { getStoredFile, storeFile, useOnline } from "@/lib/offline/engine";
import { isOffline } from "@/lib/offline/session";
import { NeedsInternet } from "@/components/OfflineStatus";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  LaserColorRadios,
  LaserOverlay,
  useLaserColor,
  useLaserHotkey,
  useLaserPointer,
  type LaserOverlayHandle,
} from "@/components/LaserOverlay";

type LectureSlideViewerProps = {
  slideId: string;
  filePath: string;
  contentType: string;
  fileName: string;
  /**
   * A deck shared with the class (`class_shared_slides`): opened through a short-lived signed
   * link from the server, with no bookmarks and no exact PDF copy (browsers can't write under
   * `shared/`). Kept on the device once opened, like private decks.
   */
  shared?: boolean;
  /**
   * Tells the page about the open deck, for the "Slide options" menu. Without it (the slides next
   * to full-screen handwriting) the viewer shows its own small menu in the slide tools.
   */
  onInfo?: (info: SlideViewerInfo | null) => void;
  /** Fills its card edge to edge, with the slide tools as the card's bottom row. */
  flush?: boolean;
};

/** What "Slide options" needs from the open deck. */
export type SlideViewerInfo = {
  /** The deck as a PDF, for "Open full size"; null when there is none. */
  url: string | null;
  /** Number of bookmarks, or null for decks without them (shared with the class). */
  bookmarks: number | null;
  showBookmarks: () => void;
};

export function LectureSlideViewer({
  slideId,
  filePath,
  contentType,
  fileName,
  shared = false,
  onInfo,
  flush = false,
}: LectureSlideViewerProps) {
  const getSharedUrl = useServerFn(sharedSlideUrl);
  const hostRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const previewerRef = useRef<{
    currentIndex: number;
    slideCount: number;
    renderNextSlide: () => void;
    renderPreSlide: () => void;
    destroy: () => void;
  } | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [slide, setSlide] = useState(1);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [scale, setScale] = useState(1);
  /** Laser pointer over the slide (never saved; see LaserOverlay). */
  const [laser, setLaser] = useState(false);
  const [laserColor, setLaserColor] = useLaserColor();
  const laserRef = useRef<LaserOverlayHandle>(null);
  const slideAreaRef = useRef<HTMLDivElement>(null);
  useLaserPointer(slideAreaRef, laserRef, laser);
  useLaserHotkey(
    topRef,
    laser,
    () => setLaser((on) => !on),
    () => setLaser(false),
  );
  /** Zoom on top of "fit to the box" (1 = whole slide visible). */
  const [zoom, setZoom] = useState(1);
  const pdfDocRef = useRef<{
    getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: unknown[] }> }>;
    numPages: number;
  } | null>(null);
  const isPptx = contentType !== PDF_TYPE;
  const online = useOnline();
  /** The exact PDF copy of a PowerPoint deck, once it exists (then shown instead of the deck). */
  const [pdfCopy, setPdfCopy] = useState<Blob | null>(null);
  /** "preparing" while the PDF copy is being made, "failed" if it couldn't be made this time. */
  const [copyStatus, setCopyStatus] = useState<"idle" | "preparing" | "failed">("idle");
  const isPdf = !isPptx || !!pdfCopy;

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    // Fit the 960×540 slide into the available box (width and height).
    const update = () =>
      setScale(
        Math.max(
          0.1,
          Math.min(1.5, (frame.clientWidth - 24) / 960, (frame.clientHeight - 24) / 540),
        ),
      );
    update();
    const observer = new ResizeObserver(update);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    let loadingTask: { destroy: () => Promise<void> } | null = null;
    setLoading(true);
    setError(null);
    setSlide(1);
    setTotal(0);
    setUrl(null);
    previewerRef.current?.destroy();
    previewerRef.current = null;

    async function load() {
      try {
        if (isPptx && !pdfCopy && !shared) {
          // A deck with an exact PDF copy opens as that PDF straight away (kept on the device
          // once viewed, for offline use).
          const copyPath = pdfCopyPath(filePath);
          const kept = await getStoredFile(copyPath);
          const copy = kept ?? (isOffline() ? null : await downloadPdfCopy(filePath));
          if (cancelled) return;
          if (copy) {
            if (!kept) void storeFile(copyPath, copy, fileName);
            setPdfCopy(copy);
            return;
          }
        }
        let data: Blob | null = pdfCopy;
        if (!data) {
          // Added offline, or viewed before on this device: open the kept copy.
          data = await getStoredFile(filePath);
        }
        if (!data) {
          if (isOffline())
            throw new Error(
              "These slides haven't been opened on this device yet. Open them once with internet to use them offline.",
            );
          if (shared) {
            const { url: signed } = await getSharedUrl({ data: { id: slideId } });
            const res = await fetch(signed);
            if (!res.ok) throw new Error("Could not open the shared slides.");
            data = await res.blob();
          } else {
            const download = await supabase.storage.from("lecture-slides").download(filePath);
            if (download.error || !download.data)
              throw download.error ?? new Error("Could not open file");
            data = download.data;
          }
          void storeFile(filePath, data, fileName);
        }
        if (cancelled) return;
        if (!isPptx || pdfCopy) {
          objectUrl = URL.createObjectURL(data);
          setUrl(objectUrl);
          void (async () => {
            try {
              const pdfjs = await import("pdfjs-dist");
              const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
              pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
              const task = pdfjs.getDocument({ data: new Uint8Array(await data.arrayBuffer()) });
              loadingTask = task;
              if (cancelled) {
                void task.destroy();
                return;
              }
              const doc = await task.promise;
              if (cancelled) return;
              pdfDocRef.current = doc as unknown as typeof pdfDocRef.current;
              setPdfReady((t) => t + 1);
            } catch {
              /* overview just stays unavailable */
            }
          })();
        } else {
          const { openDeck } = await import("@/lib/pptx-deck");
          if (cancelled || !hostRef.current) return;
          // Repairs decks the viewer can't fully read and draws each slide on its own.
          const { viewer } = await openDeck(hostRef.current, await data.arrayBuffer(), {
            width: 960,
            height: 540,
          });
          previewerRef.current = viewer;
          if (cancelled) return;
          setTotal(viewer.slideCount);
          const saved = Number(localStorage.getItem(`slide-pos:${slideId}`)) || 1;
          const target = Math.min(Math.max(saved, 1), viewer.slideCount) - 1;
          let guard = 0;
          while (viewer.currentIndex < target && guard++ < 10000) viewer.renderNextSlide();
          setSlide(viewer.currentIndex + 1);
          // Make the exact PDF copy in the background (shared with a conversion already running,
          // e.g. the one started by the upload) and switch to it on the same slide when it's ready.
          // Converting needs internet: offline the deck is shown as it is.
          if (isOffline() || shared) return;
          setCopyStatus("preparing");
          void ensurePdfCopy(filePath, data).then((pdf) => {
            if (cancelled) return;
            if (!pdf) {
              setCopyStatus("failed");
              return;
            }
            const at = Math.min(
              Math.max(1, (previewerRef.current?.currentIndex ?? 0) + 1),
              viewer.slideCount,
            );
            try {
              localStorage.setItem(`slide-pos:${slideId}`, String(at));
            } catch {
              /* private mode */
            }
            setPdfPage(at);
            setPdfJump(at);
            setCopyStatus("idle");
            setPdfCopy(pdf);
            toast.success("Exact slides ready");
          });
        }
      } catch (cause) {
        if (!cancelled)
          setError(cause instanceof Error ? cause.message : "Could not open the slides");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
      previewerRef.current?.destroy();
      previewerRef.current = null;
      pdfDocRef.current = null;
      loadingTask?.destroy().catch(() => {});
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath, contentType, pdfCopy]);

  // While the exact slides are being made, "Write on slide" says so.
  useEffect(() => {
    if (copyStatus !== "preparing") return;
    return registerPreparingSlides();
  }, [copyStatus]);

  const queryClient = useQueryClient();
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfJump, setPdfJump] = useState<number | null>(null);
  const [jumpTick, setJumpTick] = useState(0);
  const [comment, setComment] = useState("");
  const [adding, setAdding] = useState(false);
  const { data: bookmarks } = useQuery({
    queryKey: ["slide-bookmarks", slideId],
    enabled: !shared,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("slide_bookmarks")
        .select("id, slide_number, comment, created_at")
        .eq("slide_id", slideId)
        .order("slide_number")
        .order("created_at");
      if (error) throw error;
      return data;
    },
  });
  const currentNumber = isPdf ? pdfPage : slide;
  const [pdfReady, setPdfReady] = useState(0);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [slideInfo, setSlideInfo] = useState<{ headline: string; text: string } | null>(null);
  const pdfScrollRef = useRef<HTMLDivElement>(null);
  // Space available for one PDF page (scroll box minus its padding); pages fit inside it.
  const [pdfBox, setPdfBox] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = pdfScrollRef.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const measure = () => {
      const w = el.clientWidth - 24;
      const h = el.clientHeight - 24;
      if (w > 0 && h > 0) setPdfBox((b) => (b && b.w === w && b.h === h ? b : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(measure, 60);
    });
    ro.observe(el);
    return () => {
      clearTimeout(timer);
      ro.disconnect();
    };
  }, [url]);
  const getOverview = useServerFn(slideOverview);

  // Zoom keeps the same spot of the deck in view.
  const zoomTo = (next: number) => {
    const z = Math.min(SLIDE_MAX_ZOOM, Math.max(SLIDE_MIN_ZOOM, Math.round(next * 100) / 100));
    const el = isPdf ? pdfScrollRef.current : frameRef.current;
    if (el) {
      const fy = (el.scrollTop + el.clientHeight / 2) / Math.max(1, el.scrollHeight);
      const fx = (el.scrollLeft + el.clientWidth / 2) / Math.max(1, el.scrollWidth);
      requestAnimationFrame(() => {
        el.scrollTop = fy * el.scrollHeight - el.clientHeight / 2;
        el.scrollLeft = fx * el.scrollWidth - el.clientWidth / 2;
      });
    }
    setZoom(z);
  };
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const zoomToRef = useRef(zoomTo);
  zoomToRef.current = zoomTo;
  // ⌘/Ctrl + scroll (and trackpad pinch) and two-finger pinch on a touch screen.
  useEffect(() => {
    const els = [pdfScrollRef.current, frameRef.current].filter(Boolean) as HTMLElement[];
    let pinch: { d: number; z: number; x: number; y: number } | null = null;
    const dist = (t: TouchList) =>
      Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY);
    const mid = (t: TouchList) => ({
      x: (t[0]!.clientX + t[1]!.clientX) / 2,
      y: (t[0]!.clientY + t[1]!.clientY) / 2,
    });
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomToRef.current(zoomRef.current * Math.exp(-e.deltaY * 0.01));
    };
    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2)
        pinch = { d: dist(e.touches), z: zoomRef.current, ...mid(e.touches) };
    };
    const onMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      zoomToRef.current((pinch.z * dist(e.touches)) / pinch.d);
      // Two fingers also pan (the page itself can't scroll natively, e.g. with the laser on).
      const m = mid(e.touches);
      const box = e.currentTarget as HTMLElement;
      box.scrollLeft -= m.x - pinch.x;
      box.scrollTop -= m.y - pinch.y;
      pinch.x = m.x;
      pinch.y = m.y;
    };
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
    };
    for (const el of els) {
      el.addEventListener("wheel", onWheel, { passive: false });
      el.addEventListener("touchstart", onStart, { passive: true });
      el.addEventListener("touchmove", onMove, { passive: false });
      el.addEventListener("touchend", onEnd);
    }
    return () => {
      for (const el of els) {
        el.removeEventListener("wheel", onWheel);
        el.removeEventListener("touchstart", onStart);
        el.removeEventListener("touchmove", onMove);
        el.removeEventListener("touchend", onEnd);
      }
    };
  }, [url, loading]);

  useEffect(() => {
    if (loading || error) return;
    let cancelled = false;
    setSlideInfo(null);
    const timer = window.setTimeout(async () => {
      try {
        if (isPdf) {
          const doc = pdfDocRef.current;
          const n = Math.floor(pdfPage);
          if (!doc || n < 1 || n > doc.numPages) return;
          const content = await (await doc.getPage(n)).getTextContent();
          const items = (content.items as { str?: string; transform?: number[] }[])
            .filter((i) => i.str && i.str.trim())
            .map((i) => ({ str: i.str!.trim(), size: Math.abs(i.transform?.[3] ?? 0) }));
          if (!items.length) {
            if (!cancelled) setSlideInfo({ headline: "", text: "" });
            return;
          }
          const max = Math.max(...items.map((i) => i.size));
          const headline = items
            .filter((i) => i.size >= max * 0.85)
            .map((i) => i.str)
            .join(" ");
          if (!cancelled)
            setSlideInfo({
              headline: headline.slice(0, 300),
              text: items
                .map((i) => i.str)
                .join(" ")
                .slice(0, 3000),
            });
        } else {
          const host = hostRef.current;
          if (!host) return;
          let best = { text: "", size: 0 };
          const all: string[] = [];
          host.querySelectorAll<HTMLElement>("*").forEach((el) => {
            if (el.offsetParent === null) return;
            const own = Array.from(el.childNodes)
              .filter((c) => c.nodeType === 3)
              .map((c) => c.textContent ?? "")
              .join(" ")
              .trim();
            if (!own) return;
            all.push(own);
            const size = parseFloat(getComputedStyle(el).fontSize) || 0;
            if (size > best.size) best = { text: own, size };
          });
          if (!cancelled)
            setSlideInfo({ headline: best.text.slice(0, 300), text: all.join(" ").slice(0, 3000) });
        }
      } catch {
        if (!cancelled) setSlideInfo({ headline: "", text: "" });
      }
    }, 600);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isPdf, pdfPage, slide, loading, error, pdfReady]);

  const overview = useQuery({
    queryKey: ["slide-overview", slideInfo?.headline],
    enabled: overviewOpen && !!slideInfo?.headline,
    staleTime: Infinity,
    retry: false,
    queryFn: async () =>
      (await getOverview({ data: { headline: slideInfo!.headline, slideText: slideInfo!.text } }))
        .text,
  });

  useEffect(() => {
    if (!isPdf) return;
    const saved = Number(localStorage.getItem(`slide-pos:${slideId}`)) || 0;
    if (saved > 1) {
      setPdfPage(saved);
      setPdfJump(saved);
    }
  }, [isPdf, slideId]);

  useEffect(() => {
    if (loading || currentNumber < 1) return;
    localStorage.setItem(`slide-pos:${slideId}`, String(Math.floor(currentNumber)));
  }, [currentNumber, slideId, loading]);

  async function addBookmark() {
    const n = Math.floor(currentNumber);
    if (!n || n < 1 || (!isPdf && total && n > total)) {
      toast.error("Choose a valid slide number.");
      return;
    }
    setAdding(true);
    try {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) throw new Error("Sign in to add bookmarks.");
      const { error } = await supabase.from("slide_bookmarks").insert({
        slide_id: slideId,
        user_id: u.user.id,
        slide_number: n,
        comment: comment.trim().slice(0, 1000),
      });
      if (error) throw error;
      setComment("");
      await queryClient.invalidateQueries({ queryKey: ["slide-bookmarks", slideId] });
      toast.success(`Bookmarked ${unit.toLowerCase()} ${n}`);
    } catch (e) {
      toast.error(friendlyError(e, "Could not add bookmark"));
    } finally {
      setAdding(false);
    }
  }

  async function removeBookmark(id: string) {
    const { error } = await supabase.from("slide_bookmarks").delete().eq("id", id);
    if (error) {
      toast.error(friendlyError(error, "Something went wrong. Please try again."));
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["slide-bookmarks", slideId] });
  }

  // Track which PDF page is mostly visible while scrolling.
  useEffect(() => {
    const root = pdfScrollRef.current;
    if (!isPdf || !root || !pdfReady) return;
    const ratios = new Map<number, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) =>
          ratios.set(Number((e.target as HTMLElement).dataset["page"]), e.intersectionRatio),
        );
        let best = 0,
          bestRatio = 0;
        ratios.forEach((r, p) => {
          if (r > bestRatio) {
            bestRatio = r;
            best = p;
          }
        });
        if (best) setPdfPage(best);
      },
      { root, threshold: [0, 0.25, 0.5, 0.75, 1] },
    );
    root.querySelectorAll("[data-page]").forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [isPdf, pdfReady]);

  // Scroll to a requested PDF page (bookmark or restored position).
  useEffect(() => {
    if (!pdfJump || !pdfReady) return;
    const el = pdfScrollRef.current?.querySelector<HTMLElement>(`[data-page="${pdfJump}"]`);
    if (el && pdfScrollRef.current) pdfScrollRef.current.scrollTop = el.offsetTop;
  }, [pdfJump, jumpTick, pdfReady]);

  // "Write on slide" in the handwriting notebook renders the current PDF page as an image.
  const currentPageRef = useRef(1);
  currentPageRef.current = Math.max(1, Math.floor(currentNumber));
  useEffect(() => {
    if (!isPdf || !pdfReady) return;
    const doc = () =>
      pdfDocRef.current as unknown as {
        numPages: number;
        getPage: (n: number) => Promise<{
          getViewport: (o: { scale: number }) => { width: number; height: number };
          render: (o: object) => { promise: Promise<void> };
        }>;
      } | null;
    return registerSlideCapture({
      count: () => doc()?.numPages ?? 0,
      current: () => currentPageRef.current,
      capture: async (n, opts) => {
        const d = doc();
        if (!d || n < 1 || n > d.numPages) return null;
        const page = await d.getPage(n);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 1400 / base.width });
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        ctx.fillStyle = "#fff"; // JPEG has no transparency
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        const type = opts?.type ?? "image/png";
        const url = canvas.toDataURL(type, type === "image/jpeg" ? 0.85 : undefined);
        canvas.width = canvas.height = 0; // free the bitmap right away (iPad memory)
        return url;
      },
    });
  }, [isPdf, pdfReady]);

  function goTo(n: number) {
    if (isPdf) {
      setPdfPage(n);
      setPdfJump(n);
      setJumpTick((t) => t + 1);
      topRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      return;
    }
    const viewer = previewerRef.current;
    if (!viewer) return;
    const target = Math.min(Math.max(n, 1), viewer.slideCount) - 1;
    let guard = 0;
    while (viewer.currentIndex < target && guard++ < 10000) viewer.renderNextSlide();
    while (viewer.currentIndex > target && guard++ < 10000) viewer.renderPreSlide();
    setSlide(viewer.currentIndex + 1);
  }

  function move(direction: -1 | 1) {
    const viewer = previewerRef.current;
    if (!viewer) return;
    // The library wraps from the last slide to the first; the app stops at the ends.
    const to = viewer.currentIndex + direction;
    if (to < 0 || to >= viewer.slideCount) return;
    if (direction === -1) viewer.renderPreSlide();
    else viewer.renderNextSlide();
    setSlide(viewer.currentIndex + 1);
  }

  const ready = isPdf ? !!url : total > 0;
  const bookmarkCount = shared ? null : (bookmarks?.length ?? 0);
  // The list takes the focus when it opens and gives it back when it closes.
  const bookmarksRef = useRef<HTMLDivElement>(null);
  const focusBack = useRef<HTMLElement | null>(null);
  const showBookmarks = useCallback(() => {
    focusBack.current = document.activeElement as HTMLElement | null;
    setBookmarksOpen(true);
    requestAnimationFrame(() => bookmarksRef.current?.focus({ preventScroll: true }));
  }, []);
  const closeBookmarks = () => {
    setBookmarksOpen(false);
    focusBack.current?.focus({ preventScroll: true });
  };
  const info = useMemo(
    () => (ready ? { url, bookmarks: bookmarkCount, showBookmarks } : null),
    [ready, url, bookmarkCount, showBookmarks],
  );
  useEffect(() => {
    onInfo?.(info);
    return () => onInfo?.(null);
  }, [info, onInfo]);
  const pageCount = isPdf ? (pdfReady > 0 ? (pdfDocRef.current?.numPages ?? 0) : 0) : total;
  // A PowerPoint deck shown as its PDF copy still counts slides.
  const unit = isPptx ? "Slide" : "Page";

  return (
    <div ref={topRef} className="flex min-h-0 min-w-0 flex-1 flex-col scroll-mt-24">
      {/* Slide area: fills the card on desktop, fixed height on small screens. */}
      <div
        ref={slideAreaRef}
        className={cn(
          "relative h-[min(60dvh,calc(56vw+10rem))] min-h-[280px] overflow-hidden bg-muted lg:h-auto lg:min-h-[240px] lg:flex-1",
          !flush && "rounded-lg border border-border",
          // Laser: one finger points instead of scrolling; no text selection while pointing.
          laser &&
            "cursor-none select-none [&_[data-no-laser]]:cursor-auto [&_[data-slide-scroll]]:touch-none",
        )}
        data-laser={laser || undefined}
        data-testid="slide-area"
      >
        {loading && (
          <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">
            Opening slides…
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-destructive"
          >
            {error}
          </p>
        )}
        {url && (
          <div
            aria-label={`Lecture slides: ${fileName}`}
            ref={pdfScrollRef}
            data-slide-scroll
            className="h-full w-full overflow-auto overscroll-contain p-3"
          >
            {pdfReady > 0 &&
              pdfDocRef.current &&
              Array.from({ length: pdfDocRef.current.numPages }, (_, i) => (
                <PdfPage
                  key={`${pdfReady}-${i}`}
                  doc={pdfDocRef.current!}
                  n={i + 1}
                  box={pdfBox}
                  zoom={zoom}
                />
              ))}
          </div>
        )}
        <div
          ref={frameRef}
          data-slide-scroll
          className={cn(
            "absolute inset-0 overflow-auto p-3",
            zoom <= 1 && "grid place-items-center",
          )}
          hidden={isPdf || !!error}
        >
          <div
            className="overflow-hidden rounded-md bg-background shadow-sm"
            style={{ width: 960 * scale * zoom, height: 540 * scale * zoom }}
          >
            <div
              ref={hostRef}
              style={{
                width: 960,
                height: 540,
                transform: `scale(${scale * zoom})`,
                transformOrigin: "top left",
              }}
              className="[&_img]:max-w-none"
            />
          </div>
        </div>
        {ready && laser && <LaserOverlay ref={laserRef} color={laserColor} />}
        {ready && !isPdf && copyStatus !== "idle" && (
          <p
            role="status"
            data-no-laser
            className="absolute left-2 top-2 z-10 flex items-center gap-1.5 rounded-full border border-border bg-background/90 px-2.5 py-1 text-xs text-muted-foreground shadow-sm backdrop-blur"
            title={
              copyStatus === "preparing"
                ? "Making an exact PDF copy of this PowerPoint. You can keep using the slides."
                : "The exact slides couldn't be prepared this time. They'll be tried again the next time you open this deck."
            }
          >
            {copyStatus === "preparing" ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                Preparing exact slides…
              </>
            ) : (
              "PowerPoint view"
            )}
          </p>
        )}
        {ready && overviewOpen && (
          <div
            role="dialog"
            aria-label="AI slide overview"
            data-no-laser
            className="absolute right-3 top-3 z-10 max-h-[calc(100%-1.5rem)] w-[min(20rem,calc(100%-1.5rem))] overflow-y-auto rounded-lg border border-border bg-background/95 p-3 pr-9 text-xs shadow-lg backdrop-blur-md"
          >
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-1 top-1 h-8 w-8"
              aria-label="Close AI overview"
              onClick={() => setOverviewOpen(false)}
            >
              <X />
            </Button>
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
              <Sparkles className="h-3.5 w-3.5" /> AI overview · {unit} {Math.floor(currentNumber)}
            </div>
            {slideInfo === null ? (
              <p className="mt-2 text-muted-foreground">Reading the slide…</p>
            ) : !slideInfo.headline ? (
              <p className="mt-2 text-muted-foreground">
                No headline found on this {unit.toLowerCase()}.
              </p>
            ) : (
              <>
                <p className="mt-1 font-semibold">{slideInfo.headline}</p>
                {overview.isFetching ? (
                  <p className="mt-2 text-muted-foreground">Writing an overview…</p>
                ) : overview.error ? (
                  <p className="mt-2 text-destructive">Couldn't create an overview right now.</p>
                ) : (
                  <p className="prose-notes mt-2 text-foreground">{overview.data}</p>
                )}
                <p className="mt-2 text-xs text-muted-foreground">
                  AI-generated from the headline. It may go beyond your lecture, so check it against
                  your notes.
                </p>
              </>
            )}
          </div>
        )}
        {/* Bookmarks: floats over the slide so it never takes space from it. */}
        {ready && bookmarksOpen && (
          <div
            id="slide-bookmarks"
            ref={bookmarksRef}
            tabIndex={-1}
            role="group"
            aria-label="Bookmarks"
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.preventDefault(); // only the list closes, not full screen
              closeBookmarks();
            }}
            data-no-laser
            className="outline-none absolute inset-x-3 bottom-3 z-20 max-h-[min(18rem,calc(100%-1.5rem))] overflow-y-auto rounded-lg border border-border bg-background/95 p-3 pt-2 shadow-lg backdrop-blur-md"
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
                <Bookmark className="h-3.5 w-3.5" /> Bookmarks
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                aria-label="Close bookmarks"
                onClick={closeBookmarks}
              >
                <X />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isPdf ? (
                <label className="flex items-center gap-1 text-sm text-muted-foreground">
                  Page
                  <Input
                    type="number"
                    min={1}
                    value={pdfPage}
                    onChange={(e) => setPdfPage(Number(e.target.value))}
                    className="h-8 w-16"
                    aria-label="Page number to bookmark"
                  />
                </label>
              ) : (
                <span className="text-sm text-muted-foreground">Slide {slide}</span>
              )}
              <Input
                value={comment}
                maxLength={1000}
                onChange={(e) => setComment(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void addBookmark();
                }}
                placeholder="Add a comment (optional)"
                className="h-8 min-w-0 flex-1"
                aria-label="Bookmark comment"
              />
              <Button size="sm" onClick={() => void addBookmark()} disabled={adding}>
                <Bookmark /> {adding ? "Saving…" : "Add"}
              </Button>
            </div>
            {bookmarks && bookmarks.length > 0 ? (
              <ul className="mt-3 space-y-1.5">
                {bookmarks.map((b) => (
                  <li
                    key={b.id}
                    className={cn(
                      "flex items-start gap-2 rounded-md border px-3 py-1.5 text-sm",
                      b.slide_number === currentNumber
                        ? "border-primary bg-primary/5"
                        : "border-border",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => goTo(b.slide_number)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="font-semibold">
                        {unit} {b.slide_number}
                      </span>
                      {b.comment && (
                        <span className="mt-0.5 block break-words text-muted-foreground">
                          {b.comment}
                        </span>
                      )}
                    </button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0 text-destructive hover:text-destructive"
                      aria-label={`Remove bookmark on ${b.slide_number}`}
                      onClick={() => void removeBookmark(b.id)}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">
                Bookmark important {isPptx ? "slides" : "pages"} to jump back to them later.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Always the same height, so the slide doesn't move when the deck is ready. */}
      <div
        className={cn(
          "@container min-h-11 shrink-0 max-sm:min-h-12 pointer-coarse:min-h-12",
          flush && "border-t border-border px-2",
        )}
      >
        {ready && (
          <div
            className="flex min-h-11 flex-wrap items-center gap-0.5 max-sm:min-h-12 pointer-coarse:min-h-12"
            role="toolbar"
            aria-label="Slide tools"
          >
            {!isPdf && (
              <SlideTool label="Previous slide" disabled={slide <= 1} onClick={() => move(-1)}>
                <ChevronLeft />
              </SlideTool>
            )}
            {/* On phones a deck's counter drops the word "Slide" visually. */}
            <span
              className="shrink-0 whitespace-nowrap px-1.5 text-sm tabular-nums text-muted-foreground"
              aria-live="polite"
            >
              <span className={isPdf ? undefined : "sr-only sm:not-sr-only"}>{unit} </span>
              {Math.floor(currentNumber)}
              {pageCount ? ` / ${pageCount}` : ""}
            </span>
            {!isPdf && (
              <SlideTool label="Next slide" disabled={slide >= total} onClick={() => move(1)}>
                <ChevronRight />
              </SlideTool>
            )}
            <span className="flex-1" />
            {laser && <LaserColorRadios value={laserColor} onChange={setLaserColor} size="sm" />}
            <SlideTool
              label="Laser pointer"
              title="Laser pointer (L)"
              pressed={laser}
              onClick={() => setLaser((on) => !on)}
            >
              <Crosshair />
            </SlideTool>
            <ZoomTool zoom={zoom} onZoom={zoomTo} />
            <NeedsInternet offline={!online}>
              <SlideTool
                label="AI overview"
                text="AI overview"
                pressed={overviewOpen}
                disabled={!online}
                onClick={() => setOverviewOpen((o) => !o)}
              >
                <Sparkles />
              </SlideTool>
            </NeedsInternet>
            {!shared && (
              <SlideTool
                label={`Bookmark this ${unit.toLowerCase()}${bookmarkCount ? `, ${bookmarkCount} saved` : ""}`}
                title={`Bookmark this ${unit.toLowerCase()}`}
                text={adding ? "Saving…" : "Bookmark"}
                disabled={adding || !online}
                onClick={() => void addBookmark()}
                testId="bookmark-page"
              >
                <BookmarkPlus />
                <span className="order-2 tabular-nums" data-testid="bookmark-count">
                  {bookmarkCount}
                </span>
              </SlideTool>
            )}
            {!onInfo && (url || !shared) && <SlideOptionsMenu viewer={info} className="ml-0.5" />}
          </div>
        )}
      </div>
    </div>
  );
}

/** One slide tool: an icon, with its name where the panel is wide enough. */
function SlideTool({
  label,
  title = label,
  text,
  pressed,
  disabled,
  onClick,
  testId,
  children,
}: {
  label: string;
  title?: string;
  text?: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className={cn(
        "min-w-8 gap-1.5 px-2 text-muted-foreground max-sm:min-w-10 pointer-coarse:h-10 pointer-coarse:min-w-10",
        pressed && "bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary",
      )}
      onClick={onClick}
      aria-pressed={pressed}
      aria-label={label}
      title={title}
      disabled={disabled}
      data-testid={testId}
    >
      {children}
      {text && <span className="hidden @min-[32rem]:order-1 @min-[32rem]:inline">{text}</span>}
    </Button>
  );
}

/** The zoom level; press it for zoom out, zoom in and fit. */
function ZoomTool({ zoom, onZoom }: { zoom: number; onZoom: (z: number) => void }) {
  const pct = Math.round(zoom * 100);
  const step =
    "h-9 w-9 max-sm:h-11 max-sm:w-11 pointer-coarse:h-11 pointer-coarse:w-11 [&_svg]:size-4";
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="min-w-[3.25rem] gap-1.5 px-1.5 tabular-nums text-muted-foreground pointer-coarse:h-10"
          aria-label={`Slide zoom ${pct}%`}
          title="Zoom slides (or pinch / ⌘ + scroll)"
          data-testid="slide-zoom"
        >
          {pct}%
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        className="flex w-auto items-center gap-0.5 p-1"
        role="group"
        aria-label="Slide zoom"
      >
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className={step}
          onClick={() => onZoom(zoom / 1.25)}
          disabled={zoom <= SLIDE_MIN_ZOOM}
          aria-label="Zoom out of slides"
          title="Zoom out"
        >
          <ZoomOut />
        </Button>
        <span className="min-w-12 text-center text-sm tabular-nums">{pct}%</span>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className={step}
          onClick={() => onZoom(zoom * 1.25)}
          disabled={zoom >= SLIDE_MAX_ZOOM}
          aria-label="Zoom in on slides"
          title="Zoom in (or pinch / ⌘ + scroll)"
        >
          <ZoomIn />
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-9 gap-1.5 px-2.5 max-sm:h-11 pointer-coarse:h-11"
          onClick={() => onZoom(1)}
          disabled={zoom === 1}
          aria-label="Fit slides"
          title="Fit slides"
        >
          <Maximize2 /> Fit
        </Button>
      </PopoverContent>
    </Popover>
  );
}

const PDF_TYPE = "application/pdf";

type PdfDocLike = { getPage: (n: number) => Promise<unknown> };

/**
 * One PDF page, sized to fit the viewer box (whole page visible, never stretched) and
 * re-rendered at the new size (debounced) whenever the viewer is resized, so it stays sharp.
 */
const SLIDE_MIN_ZOOM = 0.5;
const SLIDE_MAX_ZOOM = 4;

function PdfPage({
  doc,
  n,
  box,
  zoom = 1,
}: {
  doc: PdfDocLike;
  n: number;
  box: { w: number; h: number } | null;
  zoom?: number;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(n <= 2);
  const [aspect, setAspect] = useState(9 / 16); // height / width

  // Fit the page inside the box: limited by the width, or by the height for tall pages.
  const width = box ? Math.max(120, Math.floor(Math.min(box.w, box.h / aspect) * zoom)) : null;
  const [renderWidth, setRenderWidth] = useState<number | null>(null);
  useEffect(() => {
    if (!width) return;
    const t = setTimeout(() => setRenderWidth(width), renderWidth ? 150 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || visible) return;
    const io = new IntersectionObserver(
      (e) => {
        if (e.some((x) => x.isIntersecting)) setVisible(true);
      },
      { rootMargin: "600px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || !renderWidth) return;
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    void (async () => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const page = (await doc.getPage(n)) as any;
        const canvas = canvasRef.current;
        if (cancelled || !canvas) return;
        const base = page.getViewport({ scale: 1 });
        const ratio = base.height / base.width;
        if (Math.abs(ratio - aspect) > 0.001) {
          setAspect(ratio); // re-runs with the right size
          return;
        }
        // Sharp on retina, but capped so a zoomed-in page stays within iPad canvas limits.
        const px = Math.min(renderWidth * Math.min(window.devicePixelRatio || 1, 2), 4096);
        const scale = px / base.width;
        const viewport = page.getViewport({ scale });
        // Render off-screen first so the old image stays visible until the new one is ready.
        const off = document.createElement("canvas");
        off.width = Math.floor(viewport.width);
        off.height = Math.floor(viewport.height);
        task = page.render({ canvas: off, canvasContext: off.getContext("2d"), viewport });
        await task!.promise;
        if (cancelled) return;
        canvas.width = off.width;
        canvas.height = off.height;
        canvas.getContext("2d")?.drawImage(off, 0, 0);
      } catch {
        /* render cancelled */
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [visible, doc, n, renderWidth, aspect]);

  return (
    <div
      ref={wrapRef}
      data-page={n}
      className={cn(
        // Pages enter one after another when a deck opens.
        "motion-flip-in mx-auto mb-3 overflow-hidden rounded-md bg-background shadow-sm last:mb-0",
        zoom <= 1 && "max-w-full",
      )}
      style={
        {
          width: width ?? "100%",
          aspectRatio: `${1 / aspect}`,
          "--i": n - 1,
        } as React.CSSProperties
      }
    >
      <canvas ref={canvasRef} className="block h-full w-full" aria-label={`Page ${n}`} />
    </div>
  );
}
