import { createFileRoute, Link } from "@tanstack/react-router";
import { ClassSectionButton } from "@/components/SectionPicker";
import { ClassTimer } from "@/components/ClassTimer";
import { ClassDoneControl } from "@/components/ClassDoneDialog";
import { NewsBanner, NewsBannerShowButton } from "@/components/NewsBanner";
import { useStudyAccess } from "@/hooks/useStudyAccess";
import { AskTutorButton } from "@/components/tutor/AskTutorButton";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import {
  getTranscriptionSetup,
  saveNote,
  summarizeMyNotes,
  transcribeAudioChunk,
  organizeTranscriptPart,
  transcribeHandwriting,
} from "@/lib/notes.functions";
import {
  AudioTranscriber,
  HandwritingNotebook,
  LectureSlideViewer,
  NotebookViewer,
  RecordingsList,
  ReportSlidesDialog,
  ShareSlidesDialog,
  UpgradeDialog,
  notebookHandle,
  pptxToPdf,
} from "@/components/class-parts";
import type { Recording, RecordingExportFormat } from "@/components/RecordingsList";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { NoteEditor, noteContentExtensions } from "@/components/NoteEditor";
import { NoteHistoryButton } from "@/components/NoteHistoryButton";
import type { ExportFormat, ExportPart } from "@/lib/export-notes";
import { renderNote } from "@/components/SummaryMarkdown";
import {
  escapeHtml,
  noteToPlainText,
  plainTextToHtml,
  toEditorHtml,
  transcriptToHtml,
} from "@/lib/note-format";
import { refineTranscript, type RefineProgress } from "@/lib/refine-transcript";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AUDIO_BUCKET, audioPath, listAudioIds } from "@/lib/lecture-audio";
import { PRO_REQUIRED, freeSummariesLeft, usePlan } from "@/lib/plan";
import { LAST_CLASS_KEY } from "@/lib/last-class";
import type {
  NotebookHandle,
  OpenPage,
  Paper,
  RenderedPage,
  SavedPageResult,
  Stroke,
} from "@/components/HandwritingNotebook";
import { deleteMySharedSlide, listSharedSlides } from "@/lib/shared-slides.functions";
import { slideStorageFiles } from "@/lib/slide-copy-path";
import { AdjustableClassWorkspace } from "@/components/AdjustableClassWorkspace";
import { UploadProgressIcon, useUploadProgress } from "@/components/UploadProgress";
import { useTabIndicator } from "@/hooks/use-tab-indicator";
import { classTransitionStyle, useViewTransitions } from "@/lib/motion";
import { classQueryOptions, myNoteQueryOptions, preloadClass } from "@/lib/class-queries";
import { waitAtMost } from "@/lib/wait-at-most";
import { toast } from "sonner";
import { AuthenticatedHeader } from "@/components/AuthenticatedHeader";
import { NeedsInternet, SyncStateLabel } from "@/components/OfflineStatus";
import {
  forgetFile,
  noteKey,
  pendingNote,
  pendingSlides,
  queueHandwriting,
  queueNote,
  queueSlide,
  queueSummary,
  removeQueued,
  slideKey,
  useOfflineState,
} from "@/lib/offline/engine";
import { isNetworkError } from "@/lib/offline/outbox";
import { isOffline, readLocalSession } from "@/lib/offline/session";
import { parseClassTab, type ClassTab } from "@/lib/class-tab";
import { useOpenClassTab } from "@/hooks/useOpenClassTab";
import { ALL_SAVED, NOTHING_TO_SAVE, planSave, type NotesTab } from "@/lib/save-plan";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  ArrowLeft,
  Download,
  Eye,
  FileText,
  Flag,
  Info,
  Layers,
  Users,
  FileType,
  FileUp,
  Loader2,
  Lock,
  PenLine,
  Pencil,
  Save,
  Sparkles,
  Trash2,
  User,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { cn, friendlyError } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/** Largest slide deck students can upload (matches the storage bucket limit). */
const MAX_SLIDE_BYTES = 50 * 1024 * 1024;

export const Route = createFileRoute("/_authenticated/class/$classId")({
  staticData: { sitemap: false },
  // ?tab=type|write|record|summary opens that tab (links from search).
  validateSearch: (s: Record<string, unknown>): { tab?: ClassTab } => {
    const tab = parseClassTab(s["tab"]);
    return tab ? { tab } : {};
  },
  // Going straight from one class to another starts afresh, so one class's unsaved notes can
  // never show up in (or be saved to) the other.
  remountDeps: ({ params }) => params,
  head: () => ({
    meta: [
      { title: "Class notes — LectureLoop" },
      {
        name: "description",
        content:
          "Write your class notes next to the lecture slides and get an AI summary of your own notes.",
      },
      { property: "og:title", content: "Class notes — LectureLoop" },
      {
        property: "og:description",
        content: "Personal note-taking with an AI summary of your notes.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  // Load the class so the header shows the real name when the card morphs into it. Hovering,
  // focusing or touching a card (preload="intent") starts the fetch without waiting; opening
  // waits at most ~300 ms, so slow data opens the page with its loading state instead of
  // freezing the click. (beforeLoad, not a loader: it runs on every navigation, also after
  // a preload, while a preloaded loader would only refresh in the background.)
  beforeLoad: async ({ context, params, preload }) => {
    const ready = preloadClass(context.queryClient, params.classId);
    if (!preload) await ready;
  },
  component: ClassPage,
});

function ClassPage() {
  const study = useStudyAccess();
  const viewTransitions = useViewTransitions();
  const { classId } = Route.useParams();
  // Remember the last class opened, for "Continue where you left off" on the home page.
  useEffect(() => {
    try {
      localStorage.setItem(LAST_CLASS_KEY, JSON.stringify({ id: classId, at: Date.now() }));
    } catch {
      /* private mode */
    }
  }, [classId]);
  const queryClient = useQueryClient();
  const save = useServerFn(saveNote);
  const summarize = useServerFn(summarizeMyNotes);
  const { data: myPlan, refetch: refetchPlan } = usePlan();
  const summariesLeft = freeSummariesLeft(myPlan);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const transcribe = useServerFn(transcribeHandwriting);
  const transcribeAudio = useServerFn(transcribeAudioChunk);
  const organizeTranscript = useServerFn(organizeTranscriptPart);
  const transcriptionSetupFn = useServerFn(getTranscriptionSetup);
  const { data: transcriptionSetup } = useQuery({
    queryKey: ["transcription-setup"],
    queryFn: () => transcriptionSetupFn(),
    staleTime: Infinity,
  });
  const [isRecording, setIsRecording] = useState(false);
  // Right-hand card shows either the lecture slides or the student's AI summary.
  const [rightView, setRightView] = useState<"slides" | "summary">("slides");
  const rightViewChosen = useRef(false);

  const [content, setContent] = useState("");
  const [noteId, setNoteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Which notes tab is open: the top Save button saves what belongs to it.
  const [notesTab, setNotesTab] = useState<NotesTab>("type");
  useOpenClassTab(Route.useSearch().tab, Route.useNavigate(), (tab) => {
    if (tab !== "summary") return setNotesTab(tab);
    rightViewChosen.current = true;
    setRightView("summary");
  });
  // Typed notes last saved by the Save button (until the refetched copy catches up).
  const [lastSavedContent, setLastSavedContent] = useState<string | null>(null);
  const [notebookUnsaved, setNotebookUnsaved] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [converting, setConverting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [uploadingSlides, setUploadingSlides] = useState(false);
  const [removingSlideId, setRemovingSlideId] = useState<string | null>(null);
  const [selectedSlideId, setSelectedSlideId] = useState<string | null>(null);
  const slidesInputRef = useRef<HTMLInputElement>(null);
  const slideUpload = useUploadProgress();
  // Sliding highlights for the workspace's own tab bars.
  const viewTabs = useTabIndicator<HTMLHeadingElement>("underline");
  const deckTabs = useTabIndicator<HTMLDivElement>("fill");
  const notebookDeckTabs = useTabIndicator<HTMLDivElement>("fill");

  // Offline state: queued notes/slides and whether there is a connection.
  const offlineState = useOfflineState();
  const offline = !offlineState.online;

  const { data: serverSlides } = useQuery({
    queryKey: ["lecture-slides", classId],
    queryFn: async () => {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) return [];
      const { data, error } = await supabase
        .from("lecture_slides")
        .select("id, title, file_name, file_path, content_type, created_at")
        .eq("class_id", classId)
        .eq("user_id", userId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  // Slides added offline show at once (newest first), until they're uploaded and listed.
  const offlineOps = offlineState.ops;
  const queuedSlides = useMemo(
    () => pendingSlides({ ops: offlineOps }, classId),
    [offlineOps, classId],
  );
  const queuedSlideIds = new Set(queuedSlides.map((q) => q.slideId));
  const lectureSlides = useMemo(
    () =>
      serverSlides === undefined && queuedSlides.length === 0
        ? undefined
        : [
            ...queuedSlides
              .filter((q) => !serverSlides?.some((row) => row.id === q.slideId))
              .reverse()
              .map((q) => ({
                id: q.slideId,
                title: q.title,
                file_name: q.fileName,
                file_path: q.filePath,
                content_type: q.contentType,
                created_at: q.createdAt,
              })),
            ...(serverSlides ?? []),
          ],
    [serverSlides, queuedSlides],
  );

  // Decks shared with the whole class (class_shared_slides), shown after the student's own.
  const fetchSharedSlides = useServerFn(listSharedSlides);
  const removeSharedSlide = useServerFn(deleteMySharedSlide);
  const { data: sharedSlides } = useQuery({
    queryKey: ["shared-slides", classId],
    queryFn: () => fetchSharedSlides({ data: { classId } }),
  });
  const [shareOpen, setShareOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ id: string; title: string } | null>(null);
  const [sharedToDelete, setSharedToDelete] = useState<{ id: string; title: string } | null>(null);
  type SharedDeck = NonNullable<typeof sharedSlides>[number];
  type Deck = {
    id: string;
    title: string;
    file_name: string;
    file_path: string;
    content_type: string;
    created_at: string;
    shared?: SharedDeck;
  };
  const decks = useMemo<Deck[] | undefined>(
    () =>
      lectureSlides === undefined && sharedSlides === undefined
        ? undefined
        : [
            ...(lectureSlides ?? []),
            ...(sharedSlides ?? []).map((d) => ({
              id: d.id,
              title: d.title,
              file_name: d.file_name,
              file_path: d.file_path,
              content_type: d.content_type,
              created_at: d.created_at,
              shared: d,
            })),
          ],
    [lectureSlides, sharedSlides],
  );

  const activeSlides = decks?.find((item) => item.id === selectedSlideId) ?? decks?.[0];
  const activeShared = activeSlides?.shared;

  async function confirmSharedDelete() {
    const target = sharedToDelete;
    if (!target) return;
    setRemovingSlideId(target.id);
    try {
      await removeSharedSlide({ data: { id: target.id } });
      void forgetFile(sharedSlides?.find((d) => d.id === target.id)?.file_path ?? "");
      setSelectedSlideId(null);
      await queryClient.invalidateQueries({ queryKey: ["shared-slides", classId] });
      toast.success("Shared slides removed for the whole class");
    } catch (err) {
      toast.error(friendlyError(err, "Could not remove the shared slides"));
    } finally {
      setRemovingSlideId(null);
      setSharedToDelete(null);
    }
  }

  /** Keeps a PDF picked without internet on the device and shows it at once. */
  async function queueSlideOffline(file: File, contentType: string) {
    const queued = await queueSlide(file, {
      classId,
      fileName: file.name,
      contentType,
    });
    setSelectedSlideId(queued.slideId);
    rightViewChosen.current = true;
    setRightView("slides");
    toast.success("Slides saved on this device", {
      description: "They'll upload when you're back online.",
    });
  }

  async function handleSlideUpload(file: File | undefined) {
    if (!file) return;
    // Decide the type from the file itself: many browsers report no type for .pptx files
    // (for example on a Mac without PowerPoint, or decks exported from Keynote or Google Slides).
    const contentType = await slideFileType(file);
    if (!contentType) {
      toast.error(
        /\.ppt$/i.test(file.name)
          ? "Old .ppt files aren't supported. Save it as .pptx (or PDF) and upload that."
          : /\.key$/i.test(file.name)
            ? "Keynote files aren't supported. In Keynote, use File → Export To → PowerPoint or PDF."
            : "Choose a PDF or PowerPoint (.pptx) file.",
      );
      return;
    }
    if (file.size > MAX_SLIDE_BYTES) {
      toast.error(
        `This file is ${(file.size / 1024 / 1024).toFixed(0)} MB. Slides can be up to 50 MB. Try "Reduce file size" when exporting the PDF.`,
      );
      return;
    }
    if (isOffline()) {
      if (contentType !== PDF_TYPE) {
        toast.error("PowerPoint files need internet to convert. Add a PDF, or try again online.");
      } else {
        try {
          await queueSlideOffline(file, contentType);
        } catch (err) {
          toast.error(friendlyError(err, "Could not keep the slides on this device"));
        }
      }
      if (slidesInputRef.current) slidesInputRef.current.value = "";
      return;
    }
    setUploadingSlides(true);
    slideUpload.start(file.size);
    let uploaded = false;
    try {
      const userId = readLocalSession()?.userId ?? (await supabase.auth.getUser()).data.user?.id;
      if (!userId) throw new Error("Sign in to upload slides.");
      const filePath = `${userId}/${classId}/${crypto.randomUUID()}.${contentType === PDF_TYPE ? "pdf" : "pptx"}`;
      const { error: uploadError } = await supabase.storage
        .from("lecture-slides")
        // Storage only accepts PDF and PowerPoint types, so send the checked type.
        .upload(filePath, new Blob([file], { type: contentType }), { contentType });
      if (uploadError) throw uploadError;
      slideUpload.saving();
      const { data: row, error: saveError } = await supabase
        .from("lecture_slides")
        .insert({
          class_id: classId,
          user_id: userId,
          file_path: filePath,
          file_name: file.name.slice(0, 255),
          content_type: contentType,
          title: file.name.replace(/\.(pdf|pptx)$/i, "").slice(0, 120),
        })
        .select("id")
        .single();
      if (saveError) {
        await supabase.storage.from("lecture-slides").remove([filePath]);
        throw saveError;
      }
      // Start the exact PDF copy of a PowerPoint right away; the viewer shows the deck meanwhile
      // and joins this conversion.
      if (contentType === PPTX_TYPE) pptxToPdf((m) => void m.ensurePdfCopy(filePath, file));
      setSelectedSlideId(row.id);
      await queryClient.invalidateQueries({ queryKey: ["lecture-slides", classId] });
      uploaded = true;
      toast.success("Slides uploaded");
    } catch (err) {
      // The connection dropped: keep a PDF on the device and upload it later.
      if (isNetworkError(err) && contentType === PDF_TYPE) {
        try {
          await queueSlideOffline(file, contentType);
        } catch {
          toast.error(friendlyError(err, "Could not upload slides"));
        }
      } else {
        toast.error(friendlyError(err, "Could not upload slides"));
      }
    } finally {
      if (uploaded) slideUpload.done();
      else slideUpload.fail();
      setUploadingSlides(false);
      if (slidesInputRef.current) slidesInputRef.current.value = "";
    }
  }

  async function handleSlideRename() {
    if (!activeSlides || activeSlides.shared) return;
    const name = window
      .prompt("Name these slides", activeSlides.title || activeSlides.file_name)
      ?.trim();
    if (name === undefined || name === null) return;
    const { error } = await supabase
      .from("lecture_slides")
      .update({ title: name.slice(0, 120) })
      .eq("id", activeSlides.id);
    if (error) {
      toast.error(friendlyError(error, "Something went wrong. Please try again."));
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["lecture-slides", classId] });
    toast.success("Slides renamed");
  }

  async function handleSlideRemove() {
    if (!activeSlides || activeSlides.shared) return;
    // Not uploaded yet: just drop it from this device.
    if (queuedSlideIds.has(activeSlides.id)) {
      await removeQueued(slideKey(activeSlides.id));
      await forgetFile(activeSlides.file_path);
      setSelectedSlideId(null);
      toast.success("Slides removed");
      return;
    }
    setRemovingSlideId(activeSlides.id);
    try {
      pptxToPdf((m) => m.forgetDeck(activeSlides.file_path));
      const { error } = await supabase.storage
        .from("lecture-slides")
        // A PowerPoint's exact PDF copy goes with it.
        .remove(slideStorageFiles(activeSlides.file_path));
      if (error) throw error;
      const { error: removeError } = await supabase
        .from("lecture_slides")
        .delete()
        .eq("id", activeSlides.id);
      if (removeError) throw removeError;
      void forgetFile(activeSlides.file_path);
      setSelectedSlideId(null);
      await queryClient.invalidateQueries({ queryKey: ["lecture-slides", classId] });
      toast.success("Slides removed");
    } catch (err) {
      toast.error(friendlyError(err, "Could not remove slides"));
    } finally {
      setRemovingSlideId(null);
    }
  }

  const notebookRef = useRef<NotebookHandle>(null);

  const toBlob = async (url: string) => (await fetch(url)).blob();
  const toPngBlob = async (url: string): Promise<Blob> => {
    const blob = await toBlob(url);
    if (blob.type === "image/png") return blob;
    const bmp = await createImageBitmap(blob);
    const c = document.createElement("canvas");
    c.width = bmp.width;
    c.height = bmp.height;
    c.getContext("2d")!.drawImage(bmp, 0, 0);
    bmp.close();
    return new Promise<Blob>((res, rej) =>
      c.toBlob((b) => (b ? res(b) : rej(new Error("Could not prepare the slide."))), "image/png"),
    );
  };

  /** Offline: keeps the page (image, slide background, ink) on this device and queues it. */
  async function saveHandwritingOnDevice(
    page: RenderedPage,
    transcript?: string,
  ): Promise<SavedPageResult> {
    const userId = readLocalSession()?.userId;
    if (!userId) throw new Error("You're signed out. Sign in again to save.");
    const stamp = Date.now();
    const pageId = page.savedId ?? crypto.randomUUID();
    const imagePath = page.imagePath ?? `${userId}/${classId}/${stamp}.png`;
    let backgroundPath = page.backgroundPath ?? null;
    let backgroundBlob: Blob | null = null;
    if (!backgroundPath && page.backgroundDataUrl) {
      backgroundPath = `${userId}/${classId}/${stamp}-slide.png`;
      backgroundBlob = await toPngBlob(page.backgroundDataUrl);
    }
    await queueHandwriting({
      classId,
      pageId,
      imageBlob: await toBlob(page.imageDataUrl),
      backgroundBlob,
      fields: {
        image_path: imagePath,
        notebook_id: page.notebookId,
        notebook_title: page.notebookTitle.slice(0, 200),
        page_index: Math.min(page.pageIndex, 1000),
        strokes: page.strokes,
        paper: page.paper,
        page_height: Math.round(page.height),
        background_path: backgroundPath,
        ...(transcript !== undefined ? { transcript } : {}),
      },
    });
    return { id: pageId, imagePath, backgroundPath };
  }

  /** Saves a notebook page (new or edited): PNG + slide background in storage, ink in the row. */
  async function saveHandwritingPage(
    page: RenderedPage,
    transcript?: string,
  ): Promise<SavedPageResult | null> {
    // Offline, or this page has an offline version still waiting: keep the order on the device.
    const waiting = page.savedId && offlineState.ops.some((o) => o.key === `hw:${page.savedId}`);
    if (isOffline() || waiting) {
      try {
        return await saveHandwritingOnDevice(page, transcript);
      } catch (err) {
        toast.error(friendlyError(err, "Could not save the handwritten page on this device."));
        return null;
      }
    }
    try {
      const userId = readLocalSession()?.userId ?? (await supabase.auth.getUser()).data.user?.id;
      if (!userId) throw new Error("You're signed out. Sign in again to save.");
      const stamp = Date.now();
      const imagePath = page.imagePath ?? `${userId}/${classId}/${stamp}.png`;
      const { error: uploadError } = await supabase.storage
        .from("handwriting")
        .upload(imagePath, await toBlob(page.imageDataUrl), {
          contentType: "image/png",
          upsert: true,
        });
      if (uploadError) throw uploadError;

      let backgroundPath = page.backgroundPath ?? null;
      if (!backgroundPath && page.backgroundDataUrl) {
        backgroundPath = `${userId}/${classId}/${stamp}-slide.png`;
        // Slides from "Write on all slides" are kept as light JPEGs; storage takes PNG only.
        const { error: bgError } = await supabase.storage
          .from("handwriting")
          .upload(backgroundPath, await toPngBlob(page.backgroundDataUrl), {
            contentType: "image/png",
          });
        if (bgError) throw bgError;
      }

      const fields = {
        image_path: imagePath,
        notebook_id: page.notebookId,
        notebook_title: page.notebookTitle.slice(0, 200),
        page_index: Math.min(page.pageIndex, 1000),
        strokes: page.strokes as unknown as never,
        paper: page.paper,
        page_height: Math.round(page.height),
        background_path: backgroundPath,
        ...(transcript !== undefined ? { transcript } : {}),
      };
      let id = page.savedId;
      if (id) {
        const { error } = await supabase.from("handwriting_pages").update(fields).eq("id", id);
        if (error) throw error;
      } else {
        const { data: row, error } = await supabase
          .from("handwriting_pages")
          .insert({ ...fields, class_id: classId, user_id: userId, transcript: transcript ?? "" })
          .select("id")
          .single();
        if (error) throw error;
        id = row.id;
      }
      // Keep the title the same on every page of this notebook.
      await supabase
        .from("handwriting_pages")
        .update({ notebook_title: page.notebookTitle.slice(0, 200) })
        .eq("notebook_id", page.notebookId)
        .eq("user_id", userId);
      await queryClient.invalidateQueries({ queryKey: ["handwriting", classId] });
      return { id, imagePath, backgroundPath };
    } catch (err) {
      // The connection dropped mid-save: keep it on the device instead.
      if (isNetworkError(err)) {
        try {
          return await saveHandwritingOnDevice(page, transcript);
        } catch {
          /* report the original error below */
        }
      }
      toast.error(friendlyError(err, "Could not save the handwritten page."));
      return null;
    }
  }

  async function handleSavePage(page: RenderedPage, opts?: { quiet?: boolean }) {
    const res = await saveHandwritingPage(page);
    if (res && !opts?.quiet)
      toast.success(
        isOffline() ? "Page saved on this device · will sync" : "Page saved to this class",
      );
    return res;
  }

  async function renameNotebook(id: string, title: string) {
    const { error } = await supabase
      .from("handwriting_pages")
      .update({ notebook_title: title.slice(0, 200) })
      .eq("notebook_id", id);
    if (!error) await queryClient.invalidateQueries({ queryKey: ["handwriting", classId] });
  }

  async function fileToDataUrl(url: string): Promise<string> {
    const blob = await (await fetch(url)).blob();
    return new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(blob);
    });
  }
  async function backgroundDataUrl(path: string | null): Promise<string | null> {
    if (!path) return null;
    const { data } = await supabase.storage.from("handwriting").createSignedUrl(path, 600);
    return data?.signedUrl ? fileToDataUrl(data.signedUrl) : null;
  }

  /** Converts a notebook page to typed text (AI), appends it to the notes and saves the page. */
  async function handleConvert(page: RenderedPage): Promise<SavedPageResult | null> {
    setConverting(true);
    try {
      const res = await transcribe({ data: { imageDataUrl: page.imageDataUrl } });
      if (!res.text) {
        toast.error("Nothing legible found on this page.");
        return null;
      }
      setContent(
        (prev) => (noteToPlainText(prev) ? toEditorHtml(prev) : "") + plainTextToHtml(res.text),
      );
      const saved = await saveHandwritingPage(page, res.text);
      toast.success("Added to your typed notes. Remember to save them.");
      return saved;
    } catch (err) {
      toast.error(friendlyError(err, "Could not convert handwriting"));
      return null;
    } finally {
      setConverting(false);
    }
  }

  async function openSavedPage(row: {
    id: string;
    image_path: string;
    strokes: unknown;
    paper: string;
    page_height: number;
    background_path: string | null;
  }) {
    let background: string | null = null;
    if (row.background_path) {
      const { data } = await supabase.storage
        .from("handwriting")
        .createSignedUrl(row.background_path, 600);
      if (data?.signedUrl) {
        const blob = await (await fetch(data.signedUrl)).blob();
        background = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.readAsDataURL(blob);
        });
      }
    }
    (await notebookHandle(notebookRef))?.openSaved({
      id: row.id,
      imagePath: row.image_path,
      strokes: (Array.isArray(row.strokes) ? row.strokes : []) as Stroke[],
      paper: row.paper as Paper,
      height: row.page_height,
      backgroundPath: row.background_path,
      background,
    });
  }

  async function deleteSavedPage(row: {
    id: string;
    image_path: string;
    background_path: string | null;
  }) {
    if (!window.confirm("Delete this saved handwritten page?")) return;
    const paths = [row.image_path, row.background_path].filter((x): x is string => Boolean(x));
    await supabase.storage.from("handwriting").remove(paths);
    const { error } = await supabase.from("handwriting_pages").delete().eq("id", row.id);
    if (error) {
      toast.error(friendlyError(error, "Could not delete the page."));
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["handwriting", classId] });
    toast.success("Page deleted");
  }

  const { data: pages } = useQuery({
    queryKey: ["handwriting", classId],
    queryFn: async () => {
      const { data: userData } = await supabase.auth.getUser();
      const { data, error } = await supabase
        .from("handwriting_pages")
        .select(
          "id, image_path, transcript, created_at, updated_at, strokes, paper, page_height, background_path, notebook_id, notebook_title, page_index",
        )
        .eq("class_id", classId)
        .eq("user_id", userData.user!.id)
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) throw error;
      const signed = await Promise.all(
        (data ?? []).map(async (row) => {
          const { data: url } = await supabase.storage
            .from("handwriting")
            .createSignedUrl(row.image_path, 3600);
          return { ...row, url: url?.signedUrl ?? null };
        }),
      );
      return signed;
    },
  });

  /** Saved pages grouped into notebooks (newest first); older loose pages form one group. */
  type SavedRow = NonNullable<typeof pages>[number];
  type SavedNotebook = { id: string | null; title: string; pages: SavedRow[]; updatedAt: string };
  const savedNotebooks: SavedNotebook[] = (() => {
    const groups = new Map<string, SavedNotebook>();
    for (const row of pages ?? []) {
      const key = row.notebook_id ?? "loose";
      const t = row.updated_at ?? row.created_at;
      const g = groups.get(key) ?? {
        id: row.notebook_id,
        title: row.notebook_id ? row.notebook_title || "Notebook" : "Earlier pages",
        pages: [],
        updatedAt: t,
      };
      g.pages.push(row);
      if (t > g.updatedAt) g.updatedAt = t;
      groups.set(key, g);
    }
    for (const g of groups.values())
      g.pages.sort(
        (a, b) => a.page_index - b.page_index || a.created_at.localeCompare(b.created_at),
      );
    return [...groups.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  })();

  const toOpenPage = async (row: SavedRow): Promise<OpenPage> => ({
    id: row.id,
    imagePath: row.image_path,
    strokes: (Array.isArray(row.strokes) ? row.strokes : []) as Stroke[],
    paper: row.paper as Paper,
    height: row.page_height,
    backgroundPath: row.background_path,
    background: await backgroundDataUrl(row.background_path),
  });

  /** The saved notebook open in the read-only viewer (and the page to start at). */
  const [viewing, setViewing] = useState<{ key: string; index: number } | null>(null);
  const viewingGroup = viewing
    ? savedNotebooks.find((g) => (g.id ?? "loose") === viewing.key)
    : undefined;

  /** Opens a whole saved notebook in the Handwrite tab, optionally at a given page. */
  async function openSavedNotebook(group: SavedNotebook, startIndex = 0) {
    if (!group.id) return;
    const loaded = await Promise.all(group.pages.map(toOpenPage));
    setNotesTab("write");
    (await notebookHandle(notebookRef))?.openNotebook({
      id: group.id,
      title: group.title,
      pages: loaded,
      startIndex,
    });
  }

  async function downloadSavedNotebook(group: SavedNotebook) {
    try {
      const images: string[] = [];
      for (const row of group.pages) if (row.url) images.push(await fileToDataUrl(row.url));
      const { downloadNotebookPdf } = await import("@/lib/notebook-pdf");
      await downloadNotebookPdf(group.title, images);
      toast.success(`Downloaded ${images.length}-page PDF`);
    } catch (err) {
      toast.error(friendlyError(err, "Could not create the PDF."));
    }
  }

  async function deleteSavedNotebook(group: SavedNotebook) {
    if (!group.id) return;
    const n = group.pages.length;
    if (
      !window.confirm(
        `Delete the notebook "${group.title}" and its ${n} page${n === 1 ? "" : "s"}?`,
      )
    )
      return;
    const paths = group.pages.flatMap((r) =>
      [r.image_path, r.background_path].filter((x): x is string => Boolean(x)),
    );
    if (paths.length) await supabase.storage.from("handwriting").remove(paths);
    const { error } = await supabase.from("handwriting_pages").delete().eq("notebook_id", group.id);
    if (error) {
      toast.error(friendlyError(error, "Could not delete the notebook."));
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["handwriting", classId] });
    toast.success("Notebook deleted");
  }

  const { data: recordings } = useQuery({
    queryKey: ["recordings", classId],
    queryFn: async () => {
      const { data: userData } = await supabase.auth.getUser();
      const { data, error } = await supabase
        .from("audio_transcripts")
        // "*" so this still works before the live_transcript column is added.
        .select("*")
        .eq("class_id", classId)
        .eq("user_id", userData.user!.id)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      // Which transcripts have a saved recording (null: audio storage isn't set up yet).
      const withAudio = await listAudioIds(userData.user!.id, classId);
      setAudioAvailable(withAudio !== null);
      return (data ?? []).map((r) => {
        const row = r as typeof r & { live_transcript?: string | null; refined_at?: string | null };
        return {
          id: row.id,
          title: row.title,
          transcript: row.transcript,
          duration_seconds: row.duration_seconds,
          created_at: row.created_at,
          audioPath: withAudio?.get(row.id) ?? null,
          liveTranscript: row.live_transcript ?? null,
          refinedAt: row.refined_at ?? null,
        };
      }) as Recording[];
    },
  });
  const [audioAvailable, setAudioAvailable] = useState(false);

  async function saveRecording(rec: {
    title: string;
    transcript: string;
    durationSeconds: number;
    audio?: Blob;
    language?: string;
  }): Promise<boolean> {
    try {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) throw new Error("You're signed out. Sign in again to save.");
      const { data: row, error } = await supabase
        .from("audio_transcripts")
        .insert({
          class_id: classId,
          user_id: userId,
          title: rec.title.slice(0, 200),
          transcript: rec.transcript,
          duration_seconds: rec.durationSeconds,
        })
        .select("id")
        .single();
      if (error) throw error;
      let audioSaved = false;
      if (rec.audio) {
        const type = rec.audio.type.split(";")[0] || "audio/webm";
        const path = audioPath(userId, classId, row.id, type);
        const { error: upError } = await supabase.storage
          .from(AUDIO_BUCKET)
          // Plain type (no ";codecs=…"), which the storage type check accepts.
          .upload(path, new Blob([rec.audio], { type }), {
            contentType: type,
          });
        if (upError) {
          console.error("[saveRecording:audio]", upError.message);
          toast.error(
            /exceeded|too large|maximum/i.test(upError.message)
              ? "The transcript is saved, but the recording was too long to save (limit about 3 hours)."
              : "The transcript is saved, but the audio recording couldn't be saved.",
          );
        } else {
          audioSaved = true;
          // Listen to the recording again and correct the live transcript.
          void improveRecording(
            { id: row.id, transcript: rec.transcript, audioPath: path, title: rec.title },
            rec.language,
          );
        }
      }
      await queryClient.invalidateQueries({ queryKey: ["recordings", classId] });
      toast.success(
        audioSaved
          ? "Transcript and audio saved. Now improving the transcript from the audio…"
          : "Transcript saved to this class",
      );
      return true;
    } catch (err) {
      console.error("[saveRecording]", err);
      toast.error("Could not save the transcript. It's kept here; try again.");
      return false;
    }
  }

  // "Improve with audio": progress per transcript id while the AI listens again.
  const [refining, setRefining] = useState<Record<string, RefineProgress>>({});
  const refiningRef = useRef(new Set<string>());

  async function improveRecording(
    rec: Pick<Recording, "id" | "transcript" | "audioPath" | "title" | "liveTranscript">,
    language?: string,
  ) {
    if (!rec.audioPath || refiningRef.current.has(rec.id)) return;
    refiningRef.current.add(rec.id);
    const setProgress = (p: RefineProgress | null) =>
      setRefining((m) => {
        const next = { ...m };
        if (p) next[rec.id] = p;
        else delete next[rec.id];
        return next;
      });
    try {
      // Always start from the student's own live transcript, also when improving again.
      const original = rec.liveTranscript ?? rec.transcript;
      const improved = await refineTranscript({
        audioPath: rec.audioPath,
        liveTranscript: original,
        language,
        onProgress: setProgress,
        transcribe: async (args) => (await transcribeAudio({ data: args })).text,
        organize: async (args) => (await organizeTranscript({ data: args })).text,
      });
      const refinedAt = new Date().toISOString();
      let { error } = await supabase
        .from("audio_transcripts")
        .update({
          transcript: improved.slice(0, 500_000),
          live_transcript: original,
          refined_at: refinedAt,
        } as never)
        .eq("id", rec.id);
      if (error && /live_transcript|refined_at|column/i.test(error.message)) {
        // Database not updated yet: save the improved text (the original can't be kept).
        ({ error } = await supabase
          .from("audio_transcripts")
          .update({ transcript: improved.slice(0, 500_000) })
          .eq("id", rec.id));
      }
      if (error) throw error;
      await queryClient.invalidateQueries({ queryKey: ["recordings", classId] });
      toast.success(`Transcript improved: "${rec.title}"`, {
        description: "Corrected from the audio and organised by topic.",
      });
    } catch (err) {
      console.error("[improveRecording]", err);
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(
        msg === "NO_SPEECH"
          ? "No speech was found in the recording, so the transcript was left as it was."
          : msg === "AUDIO_MISSING"
            ? "Could not open the audio recording."
            : /EncodingError|decode/i.test(msg)
              ? "This browser can't read the recording. Try “Improve with audio” in Chrome."
              : /limit for|busy/i.test(msg)
                ? msg
                : "Could not improve the transcript. Your live transcript is kept; try “Improve with audio” again.",
      );
    } finally {
      refiningRef.current.delete(rec.id);
      setProgress(null);
    }
  }

  // Leaving the page stops the improvement; ask first.
  const isRefining = Object.keys(refining).length > 0;
  useEffect(() => {
    if (!isRefining) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isRefining]);

  async function restoreLiveTranscript(rec: Recording) {
    if (!rec.liveTranscript) return;
    const { error } = await supabase
      .from("audio_transcripts")
      .update({ transcript: rec.liveTranscript, live_transcript: null, refined_at: null } as never)
      .eq("id", rec.id);
    if (error) {
      toast.error("Could not switch back to the live transcript.");
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["recordings", classId] });
    toast.success("Switched back to your live transcript");
  }

  async function deleteRecording(rec: Recording) {
    if (rec.audioPath) await supabase.storage.from(AUDIO_BUCKET).remove([rec.audioPath]);
    const { error } = await supabase.from("audio_transcripts").delete().eq("id", rec.id);
    if (error) {
      toast.error("Could not delete the transcript.");
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["recordings", classId] });
    toast.success("Transcript deleted");
  }

  function addRecordingToNotes(rec: Recording) {
    setContent(
      (prev) =>
        (noteToPlainText(prev) ? toEditorHtml(prev) : "") +
        `<h2>${escapeHtml(rec.title)}</h2>` +
        transcriptToHtml(rec.transcript),
    );
    toast.success("Transcript added to your notes. Remember to save.");
  }

  async function exportRecording(rec: Recording, format: RecordingExportFormat) {
    const base = `${klass?.code || "class"}-transcript-${rec.title}`
      .replace(/[^\w.-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");
    if (format === "txt") {
      const header = `${rec.title}\n${klass?.subject ?? ""}${klass?.code ? ` (${klass.code})` : ""}\n${new Date(rec.created_at).toLocaleString()}\n\n`;
      const url = URL.createObjectURL(new Blob([header + rec.transcript], { type: "text/plain" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${base}.txt`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return;
    }
    try {
      const { exportNotes } = await import("@/lib/export-notes");
      await exportNotes(
        {
          extensions: noteContentExtensions(),
          subject: klass?.subject ?? "Class",
          code: klass?.code ?? "",
          professor: klass?.professor ?? null,
          term: klass?.term ?? null,
          notesHtml: "",
          summary: "",
          keyPoints: [],
          transcript: { title: rec.title, text: rec.transcript },
        },
        format,
        "transcript",
      );
      toast.success(`Downloaded ${format === "docx" ? "Word" : "PDF"} file`);
    } catch (err) {
      console.error("[exportRecording]", err);
      toast.error("Could not create the file. Please try again.");
    }
  }

  const {
    data: klass,
    isError: classFailed,
    error: classError,
  } = useQuery(classQueryOptions(classId));
  // "Removed" only when the server says so, not when the connection dropped (cached class kept).
  const classMissing =
    classFailed &&
    ((classError as { code?: string } | null)?.code === "PGRST116" ||
      (!klass && !isNetworkError(classError)));

  const { data: myNote } = useQuery(myNoteQueryOptions(classId));

  // Notes typed on this device that haven't reached the server yet (newest copy).
  const queuedNote = pendingNote(offlineState, classId);
  const queuedNoteRef = useRef(queuedNote);
  queuedNoteRef.current = queuedNote;

  // Show the server copy, unless this device has a newer copy still waiting to sync.
  useEffect(() => {
    if (myNote) setNoteId(myNote.id);
    const local = queuedNoteRef.current;
    if (local) setContent(local.content);
    else if (myNote) setContent(myNote.content);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myNote, queuedNote !== null]);

  /** Saves the notes on this device and queues them for the server. */
  async function saveOnDevice(text: string) {
    await queueNote({
      classId,
      noteId: noteId ?? myNote?.id ?? null,
      content: text,
      baseUpdatedAt: myNote?.updated_at ?? null,
      baseContent: myNote?.content ?? null,
    });
  }

  // Offline (or with an older copy still waiting): every edit is saved on the device right away
  // and uploads by itself when the connection is back.
  useEffect(() => {
    if (!offline && !queuedNote) return;
    const known = queuedNote?.content ?? myNote?.content ?? "";
    if (content === known || !noteToPlainText(content)) return;
    const t = setTimeout(() => {
      saveOnDevice(content).catch((err) =>
        toast.error(friendlyError(err, "Could not save notes on this device")),
      );
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, offline, queuedNote?.content]);

  /**
   * Saves the typed notes: "saved" on the server, or "queued" on the device when offline.
   * Resolves false on failure.
   */
  async function saveTypedNotes(text = content): Promise<"saved" | "queued" | false> {
    if (!noteToPlainText(text)) {
      toast.error(NOTHING_TO_SAVE);
      return false;
    }
    try {
      // Offline, or an older offline copy is still waiting: queue behind it (keeps the order).
      if (isOffline() || queuedNoteRef.current) {
        await saveOnDevice(text);
        setLastSavedContent(text);
        toast.success(isOffline() ? "Saved on this device · will sync" : "Notes saved");
        return "queued";
      }
      const res = await save({ data: { classId, noteId, content: text } });
      setNoteId(res.id);
      setLastSavedContent(text);
      toast.success("Notes saved");
      queryClient.invalidateQueries({ queryKey: ["my-note", classId] });
      return "saved";
    } catch (err) {
      if (isNetworkError(err)) {
        try {
          await saveOnDevice(text);
          setLastSavedContent(text);
          toast.success("Saved on this device · will sync");
          return "queued";
        } catch {
          /* fall through to the error below */
        }
      }
      toast.error(friendlyError(err, "Could not save notes"));
      return false;
    }
  }

  /**
   * Version history: saves unsaved edits first, then puts `text` in the editor and saves it.
   * The edits have to reach the server, because the database keeps the text a save replaces.
   */
  async function restoreVersion(text: string): Promise<boolean> {
    if (saving || queuedNoteRef.current) return false;
    setSaving(true);
    try {
      if (typedUnsaved && (await saveTypedNotes()) !== "saved") return false;
      setNotesTab("type");
      setContent(text);
      if (!(await saveTypedNotes(text))) return false;
      // The first save's refresh may have put the older text back meanwhile.
      setContent(text);
      await waitAtMost(queryClient.invalidateQueries({ queryKey: ["my-note", classId] }), 3000);
      return true;
    } finally {
      setSaving(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    try {
      await saveTypedNotes();
    } finally {
      setSaving(false);
    }
  }

  /** The top Save button: saves what belongs to the open tab (see `planSave`). */
  async function handleTopSave() {
    if (saving) return;
    const plan = currentSavePlan();
    if (plan.disabled) {
      if (plan.reason && plan.reason !== ALL_SAVED) toast.info(plan.reason);
      return;
    }
    setSaving(true);
    try {
      if (plan.ink) await notebookRef.current?.saveAll();
      if (plan.typed) await saveTypedNotes();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) throw new Error("Not signed in");
      const { error } = await supabase
        .from("notes")
        .delete()
        .eq("class_id", classId)
        .eq("user_id", userId);
      if (error) throw error;
      setNoteId(null);
      setContent("");
      setConfirmDelete(false);
      toast.success("Your notes were deleted");
      queryClient.invalidateQueries({ queryKey: ["my-note", classId] });
    } catch (err) {
      toast.error(friendlyError(err, "Could not delete your notes"));
    } finally {
      setDeleting(false);
    }
  }

  /** "Summarize my notes": Free students first see the upgrade page (Pro or Free). */
  function handleSummarize() {
    if (!noteToPlainText(content)) {
      toast.error("Write some notes first.");
      return;
    }
    // Offline: queue it; the summary is made once the notes have synced.
    if (isOffline()) {
      void queueSummaryOffline();
      return;
    }
    if (summariesLeft !== null) {
      setUpgradeOpen(true);
      return;
    }
    void runSummarize();
  }

  async function queueSummaryOffline() {
    try {
      await saveOnDevice(content);
      await queueSummary(classId);
      toast.success("Summary requested", {
        description: "Needs internet — it will be made when you're back online.",
      });
    } catch (err) {
      toast.error(friendlyError(err, "Could not queue the summary"));
    }
  }

  async function runSummarize() {
    if (isOffline()) {
      await queueSummaryOffline();
      return;
    }
    setSummarizing(true);
    try {
      await handleSave();
      // Notes still waiting to sync: the summary runs after them, from the queue.
      if (queuedNoteRef.current || isOffline()) {
        await queueSummary(classId);
        toast.success("Summary requested", {
          description: "It will be ready once your notes sync.",
        });
        return;
      }
      await summarize({ data: { classId } });
      toast.success("Your summary is ready");
      rightViewChosen.current = true;
      setRightView("summary");
      queryClient.invalidateQueries({ queryKey: ["my-note", classId] });
      queryClient.invalidateQueries({ queryKey: ["classes"] });
      void refetchPlan();
    } catch (err) {
      if (err instanceof Error && err.message.includes(PRO_REQUIRED)) {
        void refetchPlan();
        setUpgradeOpen(true);
      } else if (isNetworkError(err)) {
        await queueSummaryOffline();
      } else {
        toast.error(friendlyError(err, "Could not summarize your notes"));
      }
    } finally {
      setSummarizing(false);
    }
  }

  const mySummary = myNote?.summary?.trim() ? myNote.summary : "";
  const keyPoints = Array.isArray(myNote?.key_points) ? (myNote.key_points as string[]) : [];
  const hasNotes = Boolean(noteToPlainText(content));
  /** The handwriting notebook has pages with ink (enables Export → Handwriting). */
  const [notebookHasInk, setNotebookHasInk] = useState(false);
  const [sectionPickerOpen, setSectionPickerOpen] = useState(false);
  const canExportHandwriting = notebookHasInk || savedNotebooks.length > 0;

  // What the top Save button would save right now on the open tab.
  const typedHasText = Boolean(noteToPlainText(content));
  const savedTypedContent = queuedNote?.content ?? myNote?.content ?? "";
  const typedUnsaved =
    typedHasText && content !== savedTypedContent && content !== lastSavedContent;
  function currentSavePlan() {
    return planSave({
      tab: notesTab,
      typedUnsaved,
      typedHasText,
      inkUnsaved: notebookUnsaved,
      inkHasContent: notebookHasInk,
    });
  }
  const savePlan = currentSavePlan();
  const saveDisabled = saving || savePlan.disabled;
  // The summary is out of date when the notes were saved (or edited) after it was generated.
  const summaryStale = Boolean(
    mySummary &&
    myNote?.summary_updated_at &&
    myNote.updated_at &&
    new Date(myNote.updated_at).getTime() - new Date(myNote.summary_updated_at).getTime() > 10_000,
  );

  // First visit: open the summary when there are no slides yet but a summary exists.
  useEffect(() => {
    if (rightViewChosen.current || decks === undefined || myNote === undefined) return;
    rightViewChosen.current = true;
    if (decks.length === 0 && mySummary) setRightView("summary");
  }, [decks, myNote, mySummary]);

  async function handleExport(format: ExportFormat, part: ExportPart) {
    setExporting(true);
    try {
      const { exportNotes } = await import("@/lib/export-notes");
      await exportNotes(
        {
          extensions: noteContentExtensions(),
          subject: klass?.subject ?? "Class",
          code: klass?.code ?? "",
          professor: klass?.professor ?? null,
          term: klass?.term ?? null,
          notesHtml: content,
          summary: mySummary,
          keyPoints,
        },
        format,
        part,
      );
      toast.success(`Downloaded ${format === "docx" ? "Word" : "PDF"} file`);
    } catch (err) {
      console.error("[export]", err);
      toast.error("Could not create the file. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  // The class was removed (e.g. moved to Recently deleted by an admin) or never existed.
  if (classMissing) {
    return (
      <div className="flex min-h-screen flex-col">
        <AuthenticatedHeader />
        <main className="mx-auto flex w-full max-w-[100rem] flex-1 flex-col items-center justify-center gap-4 px-4 py-16 text-center sm:px-6 lg:px-10 xl:px-16">
          <h1 className="text-2xl">This class isn't available</h1>
          <p className="max-w-md text-muted-foreground">
            It may have been removed by an admin. Your notes are kept, and the class will come back
            if it's restored.
          </p>
          <Button asChild>
            <Link to="/dashboard">
              <ArrowLeft className="mr-2 h-4 w-4" /> Back to dashboard
            </Link>
          </Button>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <AuthenticatedHeader trailing={klass && <Badge variant="secondary">{klass.code}</Badge>} />

      <main className="mx-auto max-w-[100rem] px-4 pt-4 pb-6 sm:px-6 lg:pb-4 lg:px-10 xl:px-16">
        {/* Compact one-line class header so the editor and slides get the height. It shares
            a View Transition name with the class card, so opening a class morphs the card. */}
        {/* lg+: a 3-column grid (title | timer | actions). The side columns share the free
            space equally so the timer sits on the header's centre line; the actions column never
            shrinks below its button and the title column keeps 15rem, so on tight widths the timer
            shifts off-centre (and wraps) instead of overlapping, and the title truncates. Narrower screens stack: title, timer (centred), actions. */}
        <div
          className="flex flex-col gap-y-2 lg:grid lg:grid-cols-[minmax(15rem,1fr)_auto_minmax(max-content,1fr)] lg:items-center lg:gap-x-4"
          style={classTransitionStyle(classId)}
          data-class-morph="header"
          data-testid="class-header"
        >
          <div className="flex min-w-0 items-center gap-3">
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-8 shrink-0 gap-1.5 px-2.5 max-sm:min-w-10"
              title="Back to dashboard"
            >
              <Link
                to="/dashboard"
                viewTransition={viewTransitions}
                preload="intent"
                aria-label="Back to dashboard"
              >
                <ArrowLeft className="h-4 w-4" />
                {/* Icon-only beside the centred timer until there is room for the label. */}
                <span className="hidden sm:inline md:hidden min-[1400px]:inline">Dashboard</span>
              </Link>
            </Button>
            <div className="flex min-w-0 flex-col gap-y-0.5">
              {/* Line 1: subject only. Line 2: professor · term · class times. */}
              <h1 className="line-clamp-2 break-words text-xl leading-tight sm:line-clamp-none sm:truncate sm:text-2xl">
                {klass?.subject ?? "Class"}
              </h1>
              <div
                className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-0.5"
                data-testid="class-header-meta"
              >
                {/* The header hides the class code on phones; it shows here instead. */}
                {klass?.code && (
                  <Badge variant="secondary" className="shrink-0 self-center sm:hidden">
                    {klass.code}
                  </Badge>
                )}
                <p className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground sm:min-h-7">
                  {klass?.professor && (
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <User className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{klass.professor}</span>
                    </span>
                  )}
                  {klass?.term ? (
                    <span className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap">
                      <span className="opacity-60">·</span>
                      {klass.term}
                    </span>
                  ) : null}
                </p>
                {klass && (
                  <ClassSectionButton
                    classId={klass.id}
                    code={klass.code}
                    subject={klass.subject}
                    termLabel={klass.term}
                    tone="quiet"
                    className="-ml-2 h-7 px-2 text-muted-foreground"
                    open={sectionPickerOpen}
                    onOpenChange={setSectionPickerOpen}
                  />
                )}
                {klass && (
                  <ClassDoneControl classId={klass.id} subject={klass.subject} className="-ml-2" />
                )}
              </div>
            </div>
          </div>
          {klass && (
            <div
              className="flex min-w-0 justify-center"
              data-testid="class-header-timer"
              data-tour="class-timer"
            >
              <ClassTimer
                classId={klass.id}
                subject={klass.subject}
                onSetTimes={() => setSectionPickerOpen(true)}
                className="items-center text-center [&>span]:justify-center [&>span>span]:justify-center"
              />
            </div>
          )}
          <div className="flex shrink-0 items-center gap-2 max-sm:flex-wrap lg:col-start-3 lg:justify-end">
            {klass && <NewsBannerShowButton classId={klass.id} />}
            {klass && (study.open || study.likely) && (
              <Button
                asChild
                variant="outline"
                size="sm"
                className={cn("gap-2 max-sm:h-11 max-sm:flex-1", study.likely && "invisible")}
              >
                <Link to="/study/$classId" params={{ classId: klass.id }} data-testid="class-study">
                  <Layers className="h-4 w-4" /> Study
                </Link>
              </Button>
            )}
            {klass && (
              <AskTutorButton
                subject={{ classId: klass.id, subject: klass.subject, code: klass.code }}
                className="max-sm:h-11 max-sm:flex-1"
              />
            )}
            <Button
              size="sm"
              className="max-sm:h-11 max-sm:flex-1"
              onClick={handleSummarize}
              disabled={summarizing}
              title={
                offline
                  ? "Needs internet — your request is queued and the summary is made when you're back online"
                  : summariesLeft === null
                    ? undefined
                    : `${summariesLeft} of ${myPlan?.freeSummariesPerWeek ?? 3} free AI summaries left this week`
              }
              data-testid="summarize-button"
              data-tour="summarize"
            >
              <Sparkles className="mr-2 h-4 w-4" />
              {summarizing ? "Summarizing…" : "Summarize my notes"}
              {offline && !summarizing && (
                <span
                  className="ml-2 rounded-full bg-white/20 px-1.5 text-[0.7rem]"
                  data-testid="needs-internet"
                >
                  Needs internet
                </span>
              )}
              {!offline && summariesLeft !== null && !summarizing && (
                <span
                  className="ml-2 rounded-full bg-white/20 px-1.5 text-[0.7rem] tabular-nums"
                  data-testid="summaries-left"
                >
                  {summariesLeft === 0 ? "Pro" : `${summariesLeft} left`}
                </span>
              )}
            </Button>
            <UpgradeDialog
              open={upgradeOpen}
              onOpenChange={setUpgradeOpen}
              onContinueFree={() => void runSummarize()}
            />
          </div>
        </div>

        {klass && (
          <NewsBanner
            classId={klass.id}
            subject={klass.subject}
            code={klass.code}
            className="mt-3"
          />
        )}

        <div className="mt-3 grid gap-6 lg:grid-cols-2">
          <AdjustableClassWorkspace>
            <section
              className="surface-paper flex min-w-0 flex-col rounded-xl p-4 sm:p-5 lg:h-full"
              data-tour="notes"
            >
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-2xl">
                  Your notes
                  <span
                    role="img"
                    title="Private: only you can see your notes and your AI summary"
                    aria-label="Private: only you can see your notes and your AI summary"
                    className="text-muted-foreground"
                  >
                    <Lock className="h-4 w-4" />
                  </span>
                </h2>
                {/* Sync state of these notes; its own line on phones. */}
                <SyncStateLabel
                  itemKey={noteKey(classId)}
                  className="order-last w-full sm:order-none sm:ml-auto sm:w-auto"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={exporting || (!hasNotes && !mySummary && !canExportHandwriting)}
                      >
                        <Download className="mr-2 h-4 w-4" />
                        {exporting ? "Exporting…" : "Export"}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-60">
                      {(["docx", "pdf"] as const).map((format, i) => (
                        <div key={format}>
                          {i > 0 && <DropdownMenuSeparator />}
                          <DropdownMenuLabel className="flex items-center gap-2 text-xs uppercase tracking-widest text-muted-foreground">
                            {format === "docx" ? (
                              <FileText className="h-3.5 w-3.5" />
                            ) : (
                              <FileType className="h-3.5 w-3.5" />
                            )}
                            {format === "docx" ? "Word (.docx)" : "PDF"}
                          </DropdownMenuLabel>
                          <DropdownMenuItem
                            disabled={!hasNotes}
                            onSelect={() => void handleExport(format, "notes")}
                          >
                            My notes
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={!mySummary}
                            onSelect={() => void handleExport(format, "summary")}
                          >
                            My AI summary
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={!hasNotes || !mySummary}
                            onSelect={() => void handleExport(format, "both")}
                          >
                            Notes + summary
                          </DropdownMenuItem>
                        </div>
                      ))}
                      {!mySummary && (
                        <p className="px-2 py-1.5 text-xs text-muted-foreground">
                          Press "Summarize my notes" to export a summary.
                        </p>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuLabel className="flex items-center gap-2 text-xs uppercase tracking-widest text-muted-foreground">
                        <PenLine className="h-3.5 w-3.5" />
                        Handwriting (PDF)
                      </DropdownMenuLabel>
                      <DropdownMenuItem
                        disabled={!notebookHasInk}
                        onSelect={() => void notebookRef.current?.downloadPdf()}
                      >
                        Current notebook
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={!savedNotebooks.length}
                        onSelect={() => {
                          const latest = savedNotebooks[0];
                          if (latest) void downloadSavedNotebook(latest);
                        }}
                      >
                        Latest saved notebook
                        {savedNotebooks[0] ? (
                          <span className="ml-auto max-w-[8rem] truncate pl-2 text-xs text-muted-foreground">
                            {savedNotebooks[0].title}
                          </span>
                        ) : null}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <TooltipProvider delayDuration={100}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        {/* Disabled buttons get no pointer events; the wrapper carries the tooltip. */}
                        <span
                          tabIndex={savePlan.disabled && !saving ? 0 : -1}
                          title={!saving && savePlan.reason ? savePlan.reason : undefined}
                          data-testid="top-save-wrapper"
                          className={cn(
                            "inline-flex",
                            saveDisabled && "cursor-not-allowed [&>*]:pointer-events-none",
                          )}
                        >
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void handleTopSave()}
                            disabled={saveDisabled}
                            aria-busy={saving}
                            aria-label={
                              saving
                                ? "Saving"
                                : savePlan.reason
                                  ? `Save — ${savePlan.reason}`
                                  : "Save"
                            }
                            data-testid="top-save"
                          >
                            {saving ? (
                              <Loader2
                                className="mr-2 h-4 w-4 animate-spin"
                                data-testid="top-save-spinner"
                              />
                            ) : (
                              <Save className="mr-2 h-4 w-4" />
                            )}
                            {saving ? "Saving…" : "Save"}
                          </Button>
                        </span>
                      </TooltipTrigger>
                      {!saving && savePlan.reason && (
                        <TooltipContent>{savePlan.reason}</TooltipContent>
                      )}
                    </Tooltip>
                  </TooltipProvider>
                  <NoteHistoryButton
                    noteId={noteId}
                    content={content}
                    offline={offline}
                    busy={saving || queuedNote !== null}
                    onRestore={restoreVersion}
                  />
                  <NeedsInternet offline={offline}>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setConfirmDelete(true)}
                      disabled={offline || deleting || (!noteId && !noteToPlainText(content))}
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      {deleting ? "Deleting…" : "Delete"}
                    </Button>
                  </NeedsInternet>
                </div>
              </div>

              <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete your notes for this class?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This permanently removes everything you have written for this class, including
                      its AI summary. It cannot be undone.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={deleting}>Keep my notes</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={(e) => {
                        e.preventDefault();
                        handleDelete();
                      }}
                      disabled={deleting}
                    >
                      {deleting ? "Deleting…" : "Yes, delete permanently"}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>

              <Tabs
                value={notesTab}
                onValueChange={(v) => setNotesTab(v as NotesTab)}
                className="mt-4 flex min-h-0 flex-1 flex-col"
              >
                <TabsList className="w-full shrink-0 justify-start">
                  <TabsTrigger value="type" data-tour="tab-type">
                    Type
                  </TabsTrigger>
                  <TabsTrigger value="write" data-tour="tab-write">
                    Handwrite
                  </TabsTrigger>
                  <TabsTrigger value="record" className="gap-1.5" data-tour="tab-record">
                    {isRecording && (
                      <span
                        className="h-2 w-2 animate-pulse rounded-full bg-red-500"
                        aria-label="Recording"
                      />
                    )}
                    Transcribe
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="type" className="flex min-h-0 flex-1 flex-col">
                  <NoteEditor
                    value={content}
                    onChange={setContent}
                    fill
                    placeholder="Start writing what the professor is covering…"
                  />
                </TabsContent>
                {/* Kept mounted so notebook pages and undo history survive switching tabs. */}
                <TabsContent
                  value="write"
                  forceMount
                  className="min-h-0 flex-1 data-[state=inactive]:hidden lg:overflow-y-auto lg:pr-1"
                >
                  <div className="mt-3">
                    <HandwritingNotebook
                      ref={notebookRef}
                      onHasContentChange={setNotebookHasInk}
                      onUnsavedChange={setNotebookUnsaved}
                      classId={classId}
                      converting={converting}
                      offline={offline}
                      onConvert={handleConvert}
                      onSave={handleSavePage}
                      onRenameNotebook={(id, t) => void renameNotebook(id, t)}
                      defaultTitle={`${klass?.code ? `${klass.code} ` : ""}notebook · ${new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" })}`}
                      slidesPanel={
                        activeSlides ? (
                          <div className="flex min-h-0 flex-1 flex-col gap-2">
                            {decks && decks.length > 1 && (
                              <div
                                ref={notebookDeckTabs.listRef}
                                className="relative flex shrink-0 gap-1 overflow-x-auto rounded-lg bg-muted p-1 [scrollbar-width:none]"
                                role="tablist"
                                aria-label="Slide decks"
                              >
                                <span
                                  ref={notebookDeckTabs.indicatorRef}
                                  className="motion-tab-indicator rounded-md bg-background shadow-sm"
                                  aria-hidden="true"
                                />
                                {decks.map((item) => (
                                  <button
                                    key={item.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={item.id === activeSlides.id}
                                    onClick={() => setSelectedSlideId(item.id)}
                                    className={cn(
                                      "max-w-[12rem] shrink-0 truncate rounded-md px-2.5 py-1 text-xs font-medium max-sm:min-h-10 max-sm:text-sm",
                                      item.id === activeSlides.id
                                        ? "bg-background text-foreground shadow-sm"
                                        : "text-muted-foreground hover:text-foreground",
                                    )}
                                  >
                                    {item.title || item.file_name}
                                    {item.shared && <ClassBadge />}
                                  </button>
                                ))}
                              </div>
                            )}
                            <LectureSlideViewer
                              key={`fullscreen-${activeSlides.id}`}
                              slideId={activeSlides.id}
                              filePath={activeSlides.file_path}
                              fileName={activeSlides.file_name}
                              contentType={activeSlides.content_type}
                              shared={Boolean(activeShared)}
                            />
                          </div>
                        ) : undefined
                      }
                    />
                  </div>

                  <div className="mt-6">
                    <p className="text-xs uppercase tracking-widest text-muted-foreground">
                      Saved notebooks
                    </p>
                    <NotebookViewer
                      open={Boolean(viewingGroup)}
                      onOpenChange={(o) => !o && setViewing(null)}
                      title={viewingGroup?.title ?? ""}
                      pages={(viewingGroup?.pages ?? []).map((r) => ({ id: r.id, url: r.url }))}
                      startIndex={viewing?.index ?? 0}
                      onDownload={
                        viewingGroup ? () => void downloadSavedNotebook(viewingGroup) : undefined
                      }
                      onEdit={(i) => {
                        const g = viewingGroup;
                        setViewing(null);
                        if (!g) return;
                        if (g.id) void openSavedNotebook(g, i);
                        else if (g.pages[i] && Array.isArray(g.pages[i]!.strokes))
                          void openSavedPage(g.pages[i]!);
                      }}
                    />
                    {savedNotebooks.length > 0 ? (
                      <ul className="mt-3 space-y-3" data-testid="saved-notebooks">
                        {savedNotebooks.map((nb) => (
                          <li
                            key={nb.id ?? "loose"}
                            className="rounded-lg border border-border/60 bg-background/60 p-3"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium">{nb.title}</p>
                                <p className="text-xs text-muted-foreground">
                                  {nb.pages.length} page{nb.pages.length === 1 ? "" : "s"} · updated{" "}
                                  {new Date(nb.updatedAt).toLocaleString()}
                                </p>
                              </div>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setViewing({ key: nb.id ?? "loose", index: 0 })}
                                aria-label={`View ${nb.title}`}
                                title="View the pages (no editing)"
                              >
                                <Eye className="mr-1.5 h-3.5 w-3.5" /> View
                              </Button>
                              {nb.id && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => void openSavedNotebook(nb)}
                                  aria-label={`Open ${nb.title}`}
                                  title="Open to keep writing"
                                >
                                  <Pencil className="mr-1.5 h-3.5 w-3.5" /> Open
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void downloadSavedNotebook(nb)}
                                aria-label={`Download ${nb.title} as PDF`}
                              >
                                <Download className="mr-1.5 h-3.5 w-3.5" /> PDF
                              </Button>
                              {nb.id && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                  onClick={() => void deleteSavedNotebook(nb)}
                                  aria-label={`Delete ${nb.title}`}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              )}
                            </div>
                            <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
                              {nb.pages.map((page, i) => (
                                <div
                                  key={page.id}
                                  className="w-28 shrink-0 overflow-hidden rounded-md border border-border/60 bg-white"
                                >
                                  <button
                                    type="button"
                                    className="block w-full"
                                    onClick={() => setViewing({ key: nb.id ?? "loose", index: i })}
                                    aria-label={`View page ${i + 1} of ${nb.title}`}
                                  >
                                    {page.url && (
                                      <img
                                        src={page.url}
                                        alt={`${nb.title}, page ${i + 1}`}
                                        loading="lazy"
                                        className="h-20 w-full object-cover object-top"
                                      />
                                    )}
                                  </button>
                                  <div className="flex items-center px-1 py-0.5">
                                    <span className="flex-1 text-[0.625rem] text-muted-foreground">
                                      Page {i + 1}
                                    </span>
                                    {Array.isArray(page.strokes) && (
                                      <button
                                        type="button"
                                        className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                                        onClick={() =>
                                          nb.id
                                            ? void openSavedNotebook(nb, i)
                                            : void openSavedPage(page)
                                        }
                                        aria-label="Edit this page"
                                        title="Edit this page"
                                      >
                                        <Pencil className="h-3 w-3" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                                      onClick={() => void deleteSavedPage(page)}
                                      aria-label="Delete this page"
                                      title="Delete this page"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-sm text-muted-foreground">
                        Notebooks you save are kept here. Open one to keep writing, or download it
                        as a single PDF.
                      </p>
                    )}
                  </div>

                  <div className="mt-6">
                    <p className="text-xs uppercase tracking-widest text-muted-foreground">
                      Saved lecture transcripts
                    </p>
                    <RecordingsList
                      recordings={recordings}
                      audioName={(r) => r.title}
                      onExport={(r, f) => void exportRecording(r, f)}
                      onAddToNotes={addRecordingToNotes}
                      onDelete={deleteRecording}
                      onImprove={(r) => void improveRecording(r)}
                      onRestoreLive={(r) => void restoreLiveTranscript(r)}
                      refining={refining}
                      emptyText="Transcripts you record in the Transcribe tab are saved here too."
                    />
                  </div>
                </TabsContent>
                {/* Kept mounted so a recording keeps running while you switch tabs. */}
                <TabsContent
                  value="record"
                  forceMount
                  className="min-h-0 flex-1 data-[state=inactive]:hidden lg:overflow-y-auto lg:pr-1"
                >
                  <AudioTranscriber
                    classId={classId}
                    defaultTitle={`${klass?.code ? `${klass.code} ` : ""}lecture – ${new Date().toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`}
                    transcribeChunk={async (args) => (await transcribeAudio({ data: args })).text}
                    onSave={saveRecording}
                    audioAvailable={audioAvailable}
                    onRecordingChange={setIsRecording}
                    whisperAvailable={transcriptionSetup?.whisper ?? false}
                    offline={offline}
                  />
                  <div className="mt-6">
                    <p className="text-xs uppercase tracking-widest text-muted-foreground">
                      Saved lecture transcripts
                    </p>
                    <RecordingsList
                      recordings={recordings}
                      audioName={(r) => r.title}
                      onExport={(r, f) => void exportRecording(r, f)}
                      onAddToNotes={addRecordingToNotes}
                      onDelete={deleteRecording}
                      onImprove={(r) => void improveRecording(r)}
                      onRestoreLive={(r) => void restoreLiveTranscript(r)}
                      refining={refining}
                    />
                  </div>
                </TabsContent>
              </Tabs>
            </section>

            <section
              className="surface-paper flex min-w-0 flex-col rounded-xl p-4 sm:p-5 lg:h-full"
              aria-label="Lecture slides and AI summary"
              data-tour="slides"
            >
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
                <h2
                  ref={viewTabs.listRef}
                  className="relative flex items-baseline gap-5 text-2xl"
                  role="tablist"
                  aria-label="Show slides or AI summary"
                >
                  <span
                    ref={viewTabs.indicatorRef}
                    className="motion-tab-indicator h-0.5 rounded-full bg-primary"
                    aria-hidden="true"
                    data-testid="view-tab-indicator"
                  />
                  {(
                    [
                      ["slides", "Slides"],
                      ["summary", "Summary"],
                    ] as const
                  ).map(([view, label]) => {
                    const active = rightView === view;
                    return (
                      <button
                        key={view}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          rightViewChosen.current = true;
                          setRightView(view);
                        }}
                        data-class-tab={view}
                        className={cn(
                          "relative inline-flex items-center gap-1.5 pb-1 transition-colors max-sm:min-h-10 after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:rounded-full after:transition-colors",
                          active
                            ? "text-foreground after:bg-primary"
                            : "text-muted-foreground/70 after:bg-transparent hover:text-foreground",
                        )}
                      >
                        {view === "summary" && <Sparkles className="h-5 w-5 text-primary" />}
                        {label}
                        {view === "summary" && summaryStale && (
                          <span
                            className="absolute -right-2.5 top-0.5 h-2 w-2 rounded-full bg-amber-500"
                            aria-label="Summary is out of date"
                          />
                        )}
                      </button>
                    );
                  })}
                </h2>
                <input
                  ref={slidesInputRef}
                  type="file"
                  accept=".pdf,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                  className="hidden"
                  aria-label="Upload lecture slides"
                  onChange={(event) => void handleSlideUpload(event.target.files?.[0])}
                />
                {rightView === "slides" ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <NeedsInternet offline={offline}>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={offline}
                        onClick={() => setShareOpen(true)}
                        data-testid="share-with-class"
                      >
                        <Users className="mr-2 h-4 w-4" />
                        Share with class
                      </Button>
                    </NeedsInternet>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={uploadingSlides}
                      onClick={() => slidesInputRef.current?.click()}
                    >
                      {slideUpload.state.phase === "idle" ? (
                        <FileUp className="mr-2 h-4 w-4" />
                      ) : (
                        <UploadProgressIcon state={slideUpload.state} />
                      )}
                      {uploadingSlides
                        ? `Uploading… ${slideUpload.state.phase === "uploading" ? `${slideUpload.state.percent}%` : ""}`.trim()
                        : slideUpload.state.phase === "done"
                          ? "Uploaded"
                          : "Add slides"}
                    </Button>
                  </div>
                ) : (
                  mySummary && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={summarizing || !hasNotes}
                      onClick={handleSummarize}
                    >
                      <Sparkles className="mr-2 h-4 w-4" />
                      {summarizing ? "Summarizing…" : "Regenerate"}
                    </Button>
                  )
                )}
              </div>

              {rightView === "summary" && (
                <div
                  className="motion-tab-panel mt-4 min-h-0 flex-1 overflow-y-auto pr-1 lg:overscroll-contain"
                  data-state="active"
                  aria-label="Your AI summary"
                >
                  {mySummary ? (
                    <>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                          <Sparkles className="h-3.5 w-3.5 text-primary" /> Summary of your notes
                        </span>
                        {myNote?.summary_updated_at && (
                          <span>
                            Generated {new Date(myNote.summary_updated_at).toLocaleString()}
                          </span>
                        )}
                        {summaryStale && (
                          <button
                            type="button"
                            onClick={handleSummarize}
                            disabled={summarizing}
                            className="ml-auto rounded-full bg-amber-100 px-2.5 py-0.5 font-medium text-amber-800 hover:bg-amber-200 dark:bg-amber-900/40 dark:text-amber-200"
                          >
                            Notes changed · update summary
                          </button>
                        )}
                      </div>
                      {keyPoints.length > 0 && (
                        <div className="mt-4 rounded-lg border border-primary/15 bg-primary/5 p-4">
                          <p className="text-xs font-semibold uppercase tracking-widest text-primary">
                            Key takeaways
                          </p>
                          <ul className="mt-2 space-y-1.5 text-[0.9375rem] leading-relaxed">
                            {keyPoints.map((point, i) => (
                              <li key={i} className="flex gap-2">
                                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary/60" />
                                <span>{point}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <div className="prose-notes mt-4 space-y-2 text-base leading-relaxed [&_h3]:mt-5 [&_h3]:text-xl">
                        {renderNote(mySummary)}
                      </div>
                    </>
                  ) : (
                    <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-border bg-background/40 px-6 text-center">
                      <span
                        className="motion-float grid h-12 w-12 place-items-center rounded-full bg-primary/10 text-primary"
                        data-testid="empty-float"
                      >
                        <Sparkles className="h-5 w-5" />
                      </span>
                      <span className="text-base font-medium">
                        Turn your notes into a study summary
                      </span>
                      <span className="max-w-xs text-sm text-muted-foreground">
                        Write your notes, then get a comprehensive summary and key takeaways of
                        everything you wrote, right here next to your notes.
                      </span>
                      <Button
                        onClick={handleSummarize}
                        disabled={summarizing || !hasNotes}
                        className="mt-1"
                      >
                        <Sparkles className="mr-2 h-4 w-4" />
                        {summarizing ? "Summarizing…" : "Summarize my notes"}
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {/* Slides stay mounted while the summary is shown, so switching back is instant. */}
              <div
                className={cn(
                  "motion-tab-panel flex min-h-0 flex-1 flex-col",
                  rightView !== "slides" && "hidden",
                )}
                data-state={rightView === "slides" ? "active" : "inactive"}
              >
                {decks && decks.length > 0 && (
                  <div className="mt-4 flex h-9 shrink-0 items-center gap-1 rounded-lg bg-muted p-1 max-sm:h-12">
                    <div
                      ref={deckTabs.listRef}
                      className="relative flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]"
                      role="tablist"
                      aria-label="Your slide decks"
                    >
                      <span
                        ref={deckTabs.indicatorRef}
                        className="motion-tab-indicator rounded-md bg-background shadow-sm"
                        aria-hidden="true"
                      />
                      {decks.map((item) => {
                        const active = item.id === activeSlides?.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            title={item.file_name}
                            onClick={() => setSelectedSlideId(item.id)}
                            className={cn(
                              "max-w-[14rem] shrink-0 truncate rounded-md px-3 py-1 text-sm font-medium transition-colors max-sm:min-h-10",
                              active
                                ? "bg-background text-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {item.title || item.file_name}
                            {item.shared && <ClassBadge />}
                          </button>
                        );
                      })}
                    </div>
                    {activeShared && (
                      <div
                        className="flex shrink-0 items-center border-l border-border/70 pl-1"
                        data-testid="shared-deck-actions"
                      >
                        <TooltipProvider delayDuration={150}>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                aria-label={activeShared.sharedBy}
                                data-testid="shared-by"
                              >
                                <Info />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              {activeShared.sharedBy}
                              {activeShared.lecture_date
                                ? ` · lecture ${new Date(`${activeShared.lecture_date}T12:00:00`).toLocaleDateString()}`
                                : ""}
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                        {activeShared.mine ? (
                          <NeedsInternet offline={offline}>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Remove shared slides for the class"
                              title="Remove shared slides for the class"
                              disabled={offline || removingSlideId === activeShared.id}
                              onClick={() =>
                                setSharedToDelete({
                                  id: activeShared.id,
                                  title: activeShared.title,
                                })
                              }
                              className="h-7 w-7 text-destructive hover:text-destructive"
                            >
                              <Trash2 />
                            </Button>
                          </NeedsInternet>
                        ) : (
                          <NeedsInternet offline={offline}>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Report these slides"
                              title="Report these slides"
                              disabled={offline}
                              onClick={() =>
                                setReportTarget({ id: activeShared.id, title: activeShared.title })
                              }
                              className="h-7 w-7"
                            >
                              <Flag />
                            </Button>
                          </NeedsInternet>
                        )}
                      </div>
                    )}
                    {activeSlides && !activeShared && (
                      <div className="flex shrink-0 items-center border-l border-border/70 pl-1">
                        <SyncStateLabel
                          itemKey={slideKey(activeSlides.id)}
                          pendingLabel="Will upload"
                          className="px-1.5"
                        />
                        <NeedsInternet
                          offline={offline || queuedSlideIds.has(activeSlides.id)}
                          label={offline ? "Needs internet" : "Rename after it uploads"}
                        >
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            aria-label="Rename slides"
                            title="Rename slides"
                            disabled={offline || queuedSlideIds.has(activeSlides.id)}
                            onClick={() => void handleSlideRename()}
                          >
                            <Pencil />
                          </Button>
                        </NeedsInternet>
                        <NeedsInternet offline={offline && !queuedSlideIds.has(activeSlides.id)}>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Remove selected slides"
                            title="Remove selected slides"
                            disabled={
                              removingSlideId === activeSlides.id ||
                              (offline && !queuedSlideIds.has(activeSlides.id))
                            }
                            onClick={() => void handleSlideRemove()}
                            className="h-7 w-7 text-destructive hover:text-destructive"
                          >
                            <Trash2 />
                          </Button>
                        </NeedsInternet>
                      </div>
                    )}
                  </div>
                )}

                {activeSlides ? (
                  <div className="mt-3 flex min-h-0 flex-1 flex-col">
                    <LectureSlideViewer
                      key={activeSlides.id}
                      slideId={activeSlides.id}
                      filePath={activeSlides.file_path}
                      fileName={activeSlides.file_name}
                      contentType={activeSlides.content_type}
                      shared={Boolean(activeShared)}
                    />
                  </div>
                ) : (
                  <div className="mt-4 flex min-h-[320px] flex-1 flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => slidesInputRef.current?.click()}
                      disabled={uploadingSlides}
                      className="flex min-h-[320px] flex-1 flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-border bg-background/40 px-6 text-center transition-colors hover:border-primary/40 hover:bg-background/70"
                    >
                      <span
                        className="motion-float grid h-12 w-12 place-items-center rounded-full bg-primary/10 text-primary"
                        data-testid="empty-float"
                      >
                        <FileUp className="h-5 w-5" />
                      </span>
                      <span className="text-base font-medium">Add your lecture slides</span>
                      <span className="max-w-xs text-sm text-muted-foreground">
                        Upload a PDF or PowerPoint (.pptx) to follow along next to your notes.
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShareOpen(true)}
                      disabled={offline}
                      className="inline-flex items-center justify-center gap-1.5 self-center rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground disabled:opacity-50 max-sm:min-h-10"
                    >
                      <Users className="h-4 w-4" />
                      Or share the professor's slides with your class
                    </button>
                  </div>
                )}
              </div>
            </section>
          </AdjustableClassWorkspace>
          <ShareSlidesDialog
            open={shareOpen}
            onOpenChange={setShareOpen}
            classId={classId}
            onShared={(id) => {
              setSelectedSlideId(id);
              rightViewChosen.current = true;
              setRightView("slides");
              void queryClient.invalidateQueries({ queryKey: ["shared-slides", classId] });
            }}
            onOpenExisting={(id) => {
              setSelectedSlideId(id);
              rightViewChosen.current = true;
              setRightView("slides");
            }}
          />
          <ReportSlidesDialog
            target={reportTarget}
            classId={classId}
            onClose={() => setReportTarget(null)}
          />
          <AlertDialog
            open={Boolean(sharedToDelete)}
            onOpenChange={(o) => !o && setSharedToDelete(null)}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Remove shared slides?</AlertDialogTitle>
                <AlertDialogDescription>
                  "{sharedToDelete?.title}" will be removed for everyone in this class.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={() => void confirmSharedDelete()}
                >
                  Remove for the class
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </main>
    </div>
  );
}

const PDF_TYPE = "application/pdf";
const PPTX_TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

/**
 * PDF or PowerPoint type for an uploaded slide deck, or null if it is neither. Uses the file
 * name and the first bytes (PDFs start with "%PDF", .pptx files are zip files starting
 * with "PK"), not the browser's reported type, which is often empty for .pptx.
 */
async function slideFileType(file: File): Promise<typeof PDF_TYPE | typeof PPTX_TYPE | null> {
  const name = file.name.toLowerCase();
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const text = String.fromCharCode(...head);
  if (name.endsWith(".pdf") && text === "%PDF") return PDF_TYPE;
  if (name.endsWith(".pptx") && text.startsWith("PK")) return PPTX_TYPE;
  return null;
}

/** Marks a deck shared with the whole class in the deck tabs. */
function ClassBadge() {
  return (
    <span
      className="ml-1.5 inline-flex items-center rounded bg-primary/10 px-1.5 py-px align-middle text-[0.65rem] font-semibold uppercase tracking-wide text-primary"
      data-testid="class-badge"
    >
      Class
    </span>
  );
}
