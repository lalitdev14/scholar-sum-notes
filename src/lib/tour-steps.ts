/**
 * The guided tour for new students (REQ-2026-12-07-guided-tour-for-new-users): the step
 * list, which steps apply, auto-start rules and tooltip placement. Pure functions only, so
 * they are unit tested; `src/components/GuidedTour.tsx` renders the tour.
 */

/** The page a step is shown on. "class" is the student's first class. */
export type TourPage = "home" | "dashboard" | "class";

/** A tab of "Your notes" on the class page that a step switches to first. */
export type TourNotesTab = "type" | "write" | "record";

export type TourStep = {
  id: string;
  page: TourPage;
  title: string;
  body: string;
  /**
   * `data-tour` names to spotlight, tried in order (the first one on screen is used). No
   * target: the step is a centred card. A target that never appears also shows the step as
   * a centred card (the text explains the feature anyway).
   */
  targets?: string[];
  /** Switch "Your notes" to this tab before looking for the target (class page only). */
  tab?: TourNotesTab;
};

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: "welcome",
    page: "home",
    title: "Welcome to LectureLoop",
    body: "Your own notebook for every class: type or handwrite notes next to the lecture slides, then turn them into an AI summary. Here's a quick look around.",
  },
  {
    id: "subjects",
    page: "home",
    title: "My subjects",
    body: "Add your classes here: search NYU's course list, or use Import from Albert to bring in your whole schedule at once.",
    targets: ["subjects"],
  },
  {
    id: "next-lecture",
    page: "home",
    title: "Next lecture and reminders",
    body: "A countdown to your next lecture, from your class times. Just below, the Reminders card can ping you 15 and 5 minutes before class.",
    targets: ["next-lecture", "reminders"],
  },
  {
    id: "classes",
    page: "dashboard",
    title: "Your classes",
    body: "Every class you've joined has a card on your dashboard. Open one to take notes; search by name or code to add more.",
    targets: ["class-card", "enroll"],
  },
  {
    id: "class-timer",
    page: "class",
    title: "Class timer",
    body: "Inside a class, the timer shows the time and how long is left in today's lecture. Set your class times in the ⋯ menu next to the class name.",
    targets: ["class-timer"],
  },
  {
    id: "notes",
    page: "class",
    title: "Your notes",
    body: "Type, Handwrite or Transcribe: pick how you take notes. Typed notes save by themselves; export, older versions and delete are in the ⋯ menu. Only you can see them.",
    targets: ["notes"],
    tab: "type",
  },
  {
    id: "handwriting",
    page: "class",
    title: "Handwriting tools",
    body: "Write with a pen or pencil: pen, highlighter and eraser, plus a laser pointer (L) to point at things while you explain.",
    targets: ["handwriting-toolbar", "tab-write"],
    tab: "write",
  },
  {
    id: "slides",
    page: "class",
    title: "Lecture slides",
    body: "Add the PDF or PowerPoint slides to follow along. Write on a slide, and zoom in to read the small print.",
    targets: ["slides"],
    tab: "type",
  },
  {
    id: "summary",
    page: "class",
    title: "Summarize my notes",
    body: "One click turns what you wrote into a clear AI study summary of your own notes.",
    targets: ["summarize"],
  },
  {
    id: "transcribe",
    page: "class",
    title: "Transcribe a lecture",
    body: "Record the lecture and get a live transcript. Run the sound check first to make sure your microphone picks up the professor.",
    targets: ["tab-record"],
    tab: "record",
  },
  {
    id: "offline",
    page: "class",
    title: "Works offline",
    body: "No Wi-Fi in the lecture hall? Keep taking notes. They're saved on this device and sync when you're back online.",
  },
  {
    id: "done",
    page: "class",
    title: "Profile and theme",
    body: "Your profile, light or dark theme and sign out are up here. Replay this tour any time from the account menu. Enjoy!",
    targets: ["account"],
  },
];

/**
 * Shown instead of the class page steps when the student hasn't joined a class yet: one
 * centred card that explains what they'll find inside a class.
 */
export const NO_CLASS_STEP: TourStep = {
  id: "inside-a-class",
  page: "dashboard",
  title: "Inside a class",
  body: "Once you join a class, open it to type or handwrite notes next to the slides (with a laser pointer), record and transcribe the lecture, see a class timer, and get an AI summary of your notes.",
};

/**
 * The steps for this student: the full list with a class, or the class page steps folded
 * into one explanation without one (the offline and profile steps then stay on the
 * dashboard).
 */
export function buildTourSteps(hasClass: boolean): TourStep[] {
  if (hasClass) return [...TOUR_STEPS];
  const out: TourStep[] = [];
  for (const step of TOUR_STEPS) {
    if (step.page !== "class") out.push(step);
    else if (step.id === "class-timer") out.push(NO_CLASS_STEP);
    else if (step.id === "offline" || step.id === "done") out.push({ ...step, page: "dashboard" });
  }
  return out;
}

/** "3 of 12" */
export function stepCounter(index: number, total: number): string {
  return `${index + 1} of ${total}`;
}

/** The step to move to from `index` (clamped; null past either end, i.e. the tour ends). */
export function nextIndex(index: number, dir: 1 | -1, total: number): number | null {
  const n = index + dir;
  if (n < 0) return 0;
  if (n >= total) return null;
  return n;
}

/** The page a path is on, for the tour (null: some other page). */
export function pageOfPath(pathname: string): TourPage | null {
  if (pathname === "/" || pathname === "") return "home";
  if (pathname === "/dashboard") return "dashboard";
  if (/^\/class\/[^/]+\/?$/.test(pathname)) return "class";
  return null;
}

/** The path of a tour page (the class page needs the class id). */
export function pathOfPage(page: TourPage, classId: string | null): string {
  if (page === "home") return "/";
  if (page === "dashboard" || !classId) return "/dashboard";
  return `/class/${classId}`;
}

/** Account metadata key set when the student finishes or skips the tour. */
export const TOUR_DONE_KEY = "tour_done_at";
/** Accounts at most this old count as new (older accounts were here before the tour). */
export const NEW_ACCOUNT_DAYS = 14;

type TourUser = {
  created_at?: string | null;
  user_metadata?: Record<string, unknown> | null;
};

/** Whether this account has finished or skipped the tour (on any device). */
export function isTourDone(user: TourUser | null | undefined): boolean {
  const v = user?.user_metadata?.[TOUR_DONE_KEY];
  return typeof v === "string" && v.length > 0;
}

/**
 * Start the tour by itself? Only for a new student (account created in the last 14 days)
 * who hasn't finished or skipped it, on any device (account metadata) or on this one
 * (`doneOnDevice`, saved when the account couldn't be updated, e.g. offline).
 */
export function shouldAutoStartTour(
  user: TourUser | null | undefined,
  now: number,
  doneOnDevice = false,
): boolean {
  if (!user || doneOnDevice || isTourDone(user)) return false;
  const created = Date.parse(user.created_at ?? "");
  if (!Number.isFinite(created)) return false;
  return now - created <= NEW_ACCOUNT_DAYS * 24 * 60 * 60 * 1000;
}

/** Metadata saved on the account when the tour is finished or skipped. */
export function tourDoneMetadata(now: Date): Record<string, string> {
  return { [TOUR_DONE_KEY]: now.toISOString() };
}

export type Rect = { top: number; left: number; width: number; height: number };
export type Size = { width: number; height: number };
export type Placement = "bottom" | "top" | "right" | "left" | "center";

/**
 * Where the tooltip goes: below the target, else above, else beside it, else over the
 * bottom of the screen; always kept fully inside the viewport (`margin` from each edge).
 * No target: centred.
 */
export function placeTooltip(
  target: Rect | null,
  tip: Size,
  viewport: Size,
  gap = 12,
  margin = 12,
): { top: number; left: number; placement: Placement } {
  const maxLeft = Math.max(margin, viewport.width - tip.width - margin);
  const maxTop = Math.max(margin, viewport.height - tip.height - margin);
  const clampX = (x: number) => Math.min(Math.max(x, margin), maxLeft);
  const clampY = (y: number) => Math.min(Math.max(y, margin), maxTop);
  if (!target) {
    return {
      top: clampY((viewport.height - tip.height) / 2),
      left: clampX((viewport.width - tip.width) / 2),
      placement: "center",
    };
  }
  const cx = target.left + target.width / 2;
  const cy = target.top + target.height / 2;
  const below = target.top + target.height + gap;
  if (below + tip.height <= viewport.height - margin) {
    return { top: clampY(below), left: clampX(cx - tip.width / 2), placement: "bottom" };
  }
  const above = target.top - gap - tip.height;
  if (above >= margin) {
    return { top: clampY(above), left: clampX(cx - tip.width / 2), placement: "top" };
  }
  const right = target.left + target.width + gap;
  if (right + tip.width <= viewport.width - margin) {
    return { top: clampY(cy - tip.height / 2), left: clampX(right), placement: "right" };
  }
  const left = target.left - gap - tip.width;
  if (left >= margin) {
    return { top: clampY(cy - tip.height / 2), left: clampX(left), placement: "left" };
  }
  // Target fills the screen (or the screen is tiny): over the bottom, inside the viewport.
  return { top: maxTop, left: clampX(cx - tip.width / 2), placement: "center" };
}

/** The part of a rect that is on screen (null when none of it is). */
export function visiblePart(r: Rect, viewport: Size): Rect | null {
  const top = Math.max(0, r.top);
  const left = Math.max(0, r.left);
  const bottom = Math.min(viewport.height, r.top + r.height);
  const right = Math.min(viewport.width, r.left + r.width);
  if (bottom <= top || right <= left) return null;
  return { top, left, width: right - left, height: bottom - top };
}
