import { createFileRoute, Link } from "@tanstack/react-router";
import { classTransitionStyle, useViewTransitions } from "@/lib/motion";
import {
  dashboardClassesQueryOptions,
  dashboardProfileQueryOptions,
  myEnrollmentsQueryOptions,
  preloadDashboard,
} from "@/lib/class-queries";
import { formatFullName } from "@/lib/format-name";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { CLASS_SECTIONS_KEY, deleteSection } from "@/lib/class-sections";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { AuthenticatedHeader } from "@/components/AuthenticatedHeader";
import { ArrowRight, BookOpen, Layers, Plus, Search, Sparkles, Trash2, User } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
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
import { useUniversityTheme } from "@/hooks/useUniversityTheme";
import { noteToPlainText } from "@/lib/note-format";
import { slideStorageFiles } from "@/lib/slide-copy-path";
import { SiteFooter } from "@/components/SiteFooter";
import {
  INK,
  SOFT_GREY,
  VIOLET,
  VIOLET_TEXT,
  boldBlock,
  boldOutline,
  boldPrimary,
  headingFont,
} from "@/lib/bold-theme";
import { NeedsInternet } from "@/components/OfflineStatus";
import { AskTutorButton } from "@/components/tutor/AskTutorButton";
import { useOnline } from "@/lib/offline/engine";
import { TrialNote } from "@/components/TrialNote";
import { useStudyAccess } from "@/hooks/useStudyAccess";
import { useStudyCards, useToday } from "@/hooks/useStudyCards";
import { isMissingTableError } from "@/lib/missing-migration";
import { isDue } from "@/lib/study-schedule";
import { STUDY_CARDS_KEY } from "@/lib/study-cards";
import { cn, friendlyError } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Class dashboard — LectureLoop" },
      {
        name: "description",
        content: "Your classes, your notes and the AI summaries of what you wrote.",
      },
      { property: "og:title", content: "Class dashboard — LectureLoop" },
      { property: "og:description", content: "Your personal class notes and AI summaries." },
    ],
  }),
  // Have the class cards ready when the page opens (e.g. "Back to dashboard" morphs the
  // class header back into its card), but never wait more than ~300 ms for them. A preload
  // (hovering "Back to dashboard") only starts the fetch.
  beforeLoad: async ({ context, preload }) => {
    const ready = preloadDashboard(context.queryClient);
    if (!preload) await ready;
  },
  component: Dashboard,
});

function Dashboard() {
  const offline = !useOnline();
  const viewTransitions = useViewTransitions();
  const queryClient = useQueryClient();
  const uniTheme = useUniversityTheme();
  const [open, setOpen] = useState(false);
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [form, setForm] = useState({ subject: "", professor: "", code: "", term: "" });

  const { data: me } = useQuery(dashboardProfileQueryOptions());

  const fullName = formatFullName(me?.full_name ?? "");

  const { data: enrollments } = useQuery(myEnrollmentsQueryOptions());

  const enrolledIds = enrollments ?? [];

  const { data: classes, isPending } = useQuery({
    ...dashboardClassesQueryOptions(enrolledIds),
    enabled: enrollments !== undefined,
  });

  const today = useToday();
  const { cards, ready: cardsReady } = useStudyCards();
  const { open: studyOpen } = useStudyAccess();
  const dueCards = studyOpen
    ? cards.filter((c) => isDue(c, today) && classes?.some((k) => k.id === c.class_id)).length
    : 0;
  // Named when removing a class deletes them, but not to a student who never had study mode.
  const mentionCards = studyOpen || cards.length > 0 || cardsReady === undefined;

  const { data: searchResults, isFetching: searching } = useQuery({
    queryKey: ["class-search", search],
    enabled: enrollOpen && search.trim().length > 0,
    queryFn: async () => {
      const term = search.trim();
      const { data, error } = await supabase
        .from("classes")
        .select("id, subject, professor, code, term")
        .or(`subject.ilike.%${term}%,code.ilike.%${term}%`)
        .order("subject")
        .limit(20);
      if (error) throw error;
      return data;
    },
  });

  const [removeTarget, setRemoveTarget] = useState<{
    id: string;
    subject: string;
    code: string;
  } | null>(null);
  const [deleteMyData, setDeleteMyData] = useState(false);
  const [removing, setRemoving] = useState(false);

  /** Unenrolls the student; optionally deletes their own notes, slides, handwriting, transcripts and study cards for the class. */
  async function removeClass() {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) throw new Error("Not signed in");
      const classId = removeTarget.id;

      if (deleteMyData) {
        const [{ data: slides, error: slidesError }, { data: pages, error: pagesError }] =
          await Promise.all([
            supabase
              .from("lecture_slides")
              .select("id, file_path")
              .eq("class_id", classId)
              .eq("user_id", userId),
            supabase
              .from("handwriting_pages")
              .select("id, image_path")
              .eq("class_id", classId)
              .eq("user_id", userId),
          ]);
        if (slidesError) throw slidesError;
        if (pagesError) throw pagesError;
        if (slides?.length) {
          await supabase.storage
            .from("lecture-slides")
            .remove(slides.flatMap((x) => slideStorageFiles(x.file_path)));
          const { error } = await supabase
            .from("lecture_slides")
            .delete()
            .eq("class_id", classId)
            .eq("user_id", userId);
          if (error) throw error;
        }
        if (pages?.length) {
          await supabase.storage.from("handwriting").remove(pages.map((x) => x.image_path));
          const { error } = await supabase
            .from("handwriting_pages")
            .delete()
            .eq("class_id", classId)
            .eq("user_id", userId);
          if (error) throw error;
        }
        // Saved lecture recordings for this class (if audio storage is set up).
        const audioFiles = await supabase.storage
          .from("lecture-audio")
          .list(`${userId}/${classId}`, { limit: 1000 });
        if (audioFiles.data?.length) {
          await supabase.storage
            .from("lecture-audio")
            .remove(audioFiles.data.map((f) => `${userId}/${classId}/${f.name}`));
        }
        const { error: transcriptsError } = await supabase
          .from("audio_transcripts")
          .delete()
          .eq("class_id", classId)
          .eq("user_id", userId);
        if (transcriptsError) throw transcriptsError;
        const { error: cardsError } = await supabase
          .from("study_cards")
          .delete()
          .eq("class_id", classId)
          .eq("user_id", userId);
        if (cardsError && !isMissingTableError(cardsError, "study_cards")) throw cardsError;
        void queryClient.invalidateQueries({ queryKey: STUDY_CARDS_KEY });
        const { error: notesError } = await supabase
          .from("notes")
          .delete()
          .eq("class_id", classId)
          .eq("user_id", userId);
        if (notesError) throw notesError;
      }

      const { error } = await supabase
        .from("enrollments")
        .delete()
        .eq("class_id", classId)
        .eq("user_id", userId);
      if (error) throw error;
      await deleteSection(classId, userId);
      queryClient.invalidateQueries({ queryKey: CLASS_SECTIONS_KEY });
      toast.success(
        deleteMyData ? "Class and your notes removed" : "Class removed from your dashboard",
      );
      setRemoveTarget(null);
      queryClient.invalidateQueries({ queryKey: ["my-enrollments"] });
      queryClient.invalidateQueries({ queryKey: ["classes"] });
    } catch (err) {
      toast.error(friendlyError(err, "Could not remove the class"));
    } finally {
      setRemoving(false);
    }
  }

  async function enroll(classId: string) {
    const { data: userData } = await supabase.auth.getUser();
    const userId = userData.user?.id;
    if (!userId) return;
    const { error } = await supabase
      .from("enrollments")
      .insert({ user_id: userId, class_id: classId });
    if (error) {
      toast.error(friendlyError(error, "Something went wrong. Please try again."));
      return;
    }
    toast.success("Enrolled");
    queryClient.invalidateQueries({ queryKey: ["my-enrollments"] });
  }

  async function createClass(e: React.FormEvent) {
    e.preventDefault();
    const { data: userData } = await supabase.auth.getUser();
    // Tie the class to the student's university so university admins can manage it.
    const { data: profile } = await supabase
      .from("profiles")
      .select("university_id")
      .eq("id", userData.user?.id ?? "")
      .maybeSingle();
    const { data: created, error } = await supabase
      .from("classes")
      .insert({
        subject: form.subject,
        professor: form.professor,
        code: form.code,
        term: form.term,
        created_by: userData.user?.id ?? null,
        university_id: profile?.university_id ?? null,
      })
      .select("id")
      .single();
    if (error) {
      toast.error(
        error.code === "23505"
          ? "A class with this code already exists. Search for it with Enroll in subject."
          : friendlyError(error, "Could not add the class. Please try again."),
      );
      return;
    }
    if (created && userData.user?.id) {
      await supabase
        .from("enrollments")
        .insert({ user_id: userData.user.id, class_id: created.id });
    }
    toast.success("Class added");
    setOpen(false);
    setForm({ subject: "", professor: "", code: "", term: "" });
    queryClient.invalidateQueries({ queryKey: ["my-enrollments"] });
    queryClient.invalidateQueries({ queryKey: ["classes"] });
  }

  return (
    <div className="flex min-h-dvh flex-col" style={{ backgroundColor: SOFT_GREY, color: INK }}>
      <AuthenticatedHeader />

      <main className="mx-auto w-full max-w-[100rem] flex-1 px-4 pb-20 pt-12 sm:px-6 sm:pt-16 lg:px-10 xl:px-16">
        <TrialNote />
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="min-w-0 max-w-3xl">
            <h1
              className="text-[2.5rem] font-semibold leading-[1.08] tracking-[-0.015em] text-balance wrap-anywhere text-bold-ink sm:text-[3.25rem]"
              style={headingFont}
            >
              Welcome back
              {fullName ? (
                <>
                  , <span style={{ color: VIOLET_TEXT }}>{fullName}</span>
                </>
              ) : null}
              .
            </h1>
            <p className="mt-4 text-[0.95rem] text-bold-text">
              <span className="font-semibold text-bold-ink">{uniTheme.name || "Your classes"}</span>
              <span className="mx-2 opacity-50">·</span>
              Only your enrolled subjects appear here. Search by name or code to add more.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {dueCards > 0 && (
              <Button
                asChild
                className="motion-pop h-11 rounded-full bg-[#d6ff5c] px-5 font-semibold text-[#0d0d12] shadow-none hover:bg-[#c8f24a] focus-visible:ring-[#6d4aff]"
              >
                <Link to="/study" data-testid="cards-due">
                  <Layers className="h-4 w-4" aria-hidden="true" />
                  {dueCards} {dueCards === 1 ? "card" : "cards"} due
                </Link>
              </Button>
            )}
            <AskTutorButton
              size="default"
              className={`h-11 px-5 ${boldOutline}`}
              data-testid="dashboard-ask-tutor"
            />
            <Dialog open={enrollOpen} onOpenChange={setEnrollOpen}>
              <NeedsInternet offline={offline}>
                <DialogTrigger asChild>
                  <Button
                    variant="outline"
                    className={`h-11 px-5 ${boldOutline}`}
                    disabled={offline}
                    data-tour="enroll"
                  >
                    <Search className="mr-2 h-4 w-4" /> Enroll in subject
                  </Button>
                </DialogTrigger>
              </NeedsInternet>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Find your subjects</DialogTitle>
                  <DialogDescription>
                    Search by subject name or subject code, then enroll to see it on your dashboard.
                  </DialogDescription>
                </DialogHeader>
                <Input
                  autoFocus
                  placeholder="e.g. Fundamental Algorithms or CSCI-GA 1170"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <div className="max-h-72 space-y-2 overflow-y-auto">
                  {search.trim() === "" && (
                    <p className="text-sm text-muted-foreground">
                      Start typing to search the class catalogue.
                    </p>
                  )}
                  {search.trim() !== "" && searching && (
                    <p className="text-sm text-muted-foreground">Searching…</p>
                  )}
                  {search.trim() !== "" && !searching && searchResults?.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      No subject matches that name or code.
                    </p>
                  )}
                  {searchResults?.map((klass) => {
                    const already = enrolledIds.includes(klass.id);
                    return (
                      <div
                        key={klass.id}
                        className="flex items-center justify-between gap-4 rounded-lg border border-border/60 px-4 py-3"
                      >
                        <div>
                          <p className="font-medium">{klass.subject}</p>
                          <p className="text-xs text-muted-foreground">
                            {klass.code} · {klass.professor}
                            {klass.term ? ` · ${klass.term}` : ""}
                          </p>
                        </div>
                        <Button size="sm" disabled={already} onClick={() => enroll(klass.id)}>
                          {already ? "Enrolled" : "Enroll"}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </DialogContent>
            </Dialog>

            <Dialog open={open} onOpenChange={setOpen}>
              <NeedsInternet offline={offline}>
                <DialogTrigger asChild>
                  <Button className={`h-11 px-5 ${boldPrimary}`} disabled={offline}>
                    <Plus className="mr-2 h-4 w-4" /> Add class
                  </Button>
                </DialogTrigger>
              </NeedsInternet>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Add a class</DialogTitle>
                  <DialogDescription>
                    Anyone signed in can join this class and contribute notes.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={createClass} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="subject">Subject</Label>
                    <Input
                      id="subject"
                      value={form.subject}
                      onChange={(e) => setForm({ ...form, subject: e.target.value })}
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="professor">Professor</Label>
                    <Input
                      id="professor"
                      value={form.professor}
                      onChange={(e) => setForm({ ...form, professor: e.target.value })}
                      required
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="code">Class code</Label>
                      <Input
                        id="code"
                        value={form.code}
                        onChange={(e) => setForm({ ...form, code: e.target.value })}
                        placeholder="CS-221"
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="term">Term</Label>
                      <Input
                        id="term"
                        value={form.term}
                        onChange={(e) => setForm({ ...form, term: e.target.value })}
                        placeholder="Fall 2026"
                      />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button type="submit">Add class</Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        <section className="mt-14" aria-label="Your classes">
          <h2
            className="flex items-center gap-3 text-3xl font-bold tracking-[-0.015em] text-bold-ink"
            style={headingFont}
          >
            Your classes
            {classes && classes.length > 0 && (
              <span className="rounded-full bg-bold-ink px-2.5 py-0.5 text-sm font-semibold tracking-normal text-bold-on-ink">
                {classes.length}
              </span>
            )}
          </h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {isPending &&
              Array.from({ length: 2 }, (_, index) => (
                <div key={index} className={`${boldBlock} space-y-5 p-6`} aria-hidden="true">
                  <Skeleton className="h-7 w-2/3" />
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              ))}
            {!isPending && classes?.length === 0 && (
              <div
                className={`${boldBlock} col-span-full flex flex-col items-center px-6 py-14 text-center`}
              >
                <span
                  className="motion-float grid h-12 w-12 place-items-center rounded-2xl text-white"
                  data-testid="empty-float"
                  style={{ backgroundColor: VIOLET }}
                >
                  <BookOpen className="h-6 w-6" aria-hidden="true" />
                </span>
                <h3
                  className="mt-5 text-3xl font-bold tracking-[-0.015em] text-bold-ink"
                  style={headingFont}
                >
                  No enrolled subjects yet
                </h3>
                <p className="mt-2 max-w-md text-[0.95rem] text-bold-text">
                  Find a subject by name or code, then take your own notes and get an AI summary of
                  them.
                </p>
                <Button
                  className={`mt-7 h-11 px-6 ${boldPrimary}`}
                  onClick={() => setEnrollOpen(true)}
                >
                  <Search className="mr-2 h-4 w-4" />
                  Enroll in subject
                </Button>
              </div>
            )}
            {classes?.map((klass) => {
              const note = klass.myNote;
              const preview = (note?.summary || noteToPlainText(note?.content ?? ""))
                .replace(/\[color=[a-z]+\]|\[\/color\]|\*\*|^#{1,3} |^- /gm, "")
                .trim();
              return (
                <Link
                  key={klass.id}
                  to="/class/$classId"
                  params={{ classId: klass.id }}
                  viewTransition={viewTransitions}
                  preload="intent"
                  style={classTransitionStyle(klass.id)}
                  data-class-morph="card"
                  data-testid="class-card"
                  data-tour="class-card"
                  className={`${boldBlock} motion-tilt group flex min-w-0 flex-col p-5 outline-none sm:p-6 transition-[transform,box-shadow] hover:-translate-y-1 hover:shadow-[0_24px_50px_-28px_rgba(13,13,18,0.45)] focus-visible:ring-2 focus-visible:ring-[#6d4aff]`}
                >
                  {/* Phones: code and remove button on their own row above the title, so the
                      title gets the full card width. */}
                  <div className="flex items-start justify-between gap-4 max-sm:flex-col-reverse max-sm:gap-2">
                    <div className="min-w-0 max-sm:w-full">
                      <h2
                        className="line-clamp-2 break-words text-2xl font-bold tracking-tight text-bold-ink"
                        style={headingFont}
                      >
                        {klass.subject}
                      </h2>
                      <p className="mt-1 flex items-center gap-2 text-sm text-bold-subtle max-sm:min-w-0">
                        <User className="h-3.5 w-3.5 max-sm:shrink-0" />
                        <span className="max-sm:truncate">{klass.professor}</span>
                      </p>
                    </div>
                    <div className="flex items-start gap-1 max-sm:w-full max-sm:items-center max-sm:justify-between">
                      <Badge
                        variant="secondary"
                        className="max-w-[9rem] truncate rounded-full bg-bold-ink px-2.5 font-semibold text-bold-on-ink hover:bg-bold-ink"
                        title={klass.code}
                      >
                        {klass.code}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="-mr-2 -mt-1.5 h-8 w-8 text-muted-foreground hover:text-destructive"
                        aria-label={`Remove ${klass.subject} from your classes`}
                        title="Remove class"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setDeleteMyData(false);
                          setRemoveTarget({
                            id: klass.id,
                            subject: klass.subject,
                            code: klass.code,
                          });
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  <p className="prose-notes mt-4 line-clamp-3 text-sm leading-relaxed text-bold-text">
                    {preview || "No notes yet — open the class to start writing."}
                  </p>

                  <div className="mt-auto flex items-center justify-between gap-2 pt-4 text-xs">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold",
                        note?.summary
                          ? "bg-[#d6ff5c] text-[#0d0d12]"
                          : "bg-bold-page text-bold-subtle",
                      )}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {note?.summary
                        ? "AI summary ready"
                        : note?.content
                          ? "Notes saved · not summarized"
                          : "No notes yet"}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-bold-violet-text">
                      Open{" "}
                      <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      </main>

      <AlertDialog
        open={Boolean(removeTarget)}
        onOpenChange={(open) => !open && !removing && setRemoveTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removeTarget?.subject}?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteMyData
                ? `The class is removed from your dashboard and your notes, AI summary, slides, handwriting${mentionCards ? ", lecture transcripts and study cards" : " and lecture transcripts"} for it are permanently deleted.`
                : "The class is removed from your dashboard. Your notes are kept and come back if you enroll in it again."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <label className="flex items-start gap-3 rounded-md border border-border p-3 text-sm">
            <Checkbox
              checked={deleteMyData}
              onCheckedChange={(v) => setDeleteMyData(v === true)}
              aria-label={`Also delete my notes, slides, handwriting${mentionCards ? ", transcripts and study cards" : " and transcripts"} for this class`}
              className="mt-0.5"
            />
            <span>
              Also delete my notes, slides, handwriting
              {mentionCards ? ", transcripts and study cards" : " and transcripts"} for this class
              <span className="block text-xs text-muted-foreground">This cannot be undone.</span>
            </span>
          </label>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={
                deleteMyData ? "bg-destructive text-white hover:bg-destructive/90" : undefined
              }
              disabled={removing}
              onClick={(e) => {
                e.preventDefault();
                void removeClass();
              }}
            >
              {removing ? "Removing…" : deleteMyData ? "Remove and delete notes" : "Remove class"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <SiteFooter />
    </div>
  );
}
