import { useRouter } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { prefersReducedMotion } from "@/lib/motion";
import { isOffline } from "@/lib/offline/session";
import {
  buildTourSteps,
  nextIndex,
  pageOfPath,
  pathOfPage,
  placeTooltip,
  stepCounter,
  tourDoneMetadata,
  visiblePart,
  type Rect,
  type TourStep,
} from "@/lib/tour-steps";

/**
 * Guided tour for new students (REQ-2026-12-07-guided-tour-for-new-users): spotlight +
 * tooltip coach marks across home, the dashboard and the student's first class. Mounted
 * once in the root layout; `startTour()` (account menu, profile page, first sign-in)
 * starts it. Targets are elements with `data-tour="…"` (see `src/lib/tour-steps.ts`).
 */

// ---- Start requests (module store, so any component can start the tour) ----

let requests = 0;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** Start (or restart) the guided tour. */
export function startTour() {
  requests += 1;
  listeners.forEach((fn) => fn());
}

/** Set on this device when the tour was finished or skipped (backs up the account flag). */
const deviceKey = (userId: string) => `lectureloop:tour-done:${userId}`;
export function isTourDoneOnDevice(userId: string): boolean {
  try {
    return localStorage.getItem(deviceKey(userId)) === "1";
  } catch {
    return false;
  }
}

async function saveTourDone() {
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) return;
  try {
    localStorage.setItem(deviceKey(userId), "1");
  } catch {
    /* storage unavailable */
  }
  if (isOffline()) return;
  try {
    await supabase.auth.updateUser({ data: tourDoneMetadata(new Date()) });
  } catch {
    /* kept on this device; the tour won't start by itself here */
  }
}

/** The student's first class (null: none yet). Uses the home page data when it's there. */
async function firstClassId(
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<string | null> {
  const cached = queryClient.getQueryData<{ classes?: { id: string }[] }>(["welcome-home"]);
  const fromCache = cached?.classes?.[0]?.id ?? null;
  if (isOffline()) return fromCache;
  try {
    const { data: s } = await supabase.auth.getSession();
    const userId = s.session?.user.id;
    if (!userId) return fromCache;
    const { data, error } = await supabase
      .from("enrollments")
      .select("class_id, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: true })
      .limit(1);
    if (error) return fromCache;
    return data?.[0]?.class_id ?? null;
  } catch {
    return fromCache;
  }
}

/**
 * Another dialog (an update pop-up, the subjects form, the mobile menu) or a menu (the
 * account menu that started the tour, until it has closed and given focus back) is open.
 */
function otherDialogOpen(): boolean {
  return !!document.querySelector(
    '[role="dialog"]:not([data-guided-tour]), [role="alertdialog"], [role="menu"]',
  );
}

function findTarget(step: TourStep): HTMLElement | null {
  for (const name of step.targets ?? []) {
    for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
  }
  return null;
}

/** Switches "Your notes" to a tab (Radix tabs change on mouse down). */
function pressTab(tab: string): boolean {
  const el = document.querySelector<HTMLElement>(`[data-tour="tab-${tab}"]`);
  if (!el) return false;
  if (el.getAttribute("data-state") !== "active") {
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
  }
  return true;
}

const sameRect = (a: Rect | null, b: Rect | null) =>
  a === b ||
  (!!a &&
    !!b &&
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5);

const PAD = 6;
const WAIT_MS = 8000;

type Tour = {
  steps: TourStep[];
  classId: string | null;
  returnTo: string;
};

export function GuidedTour() {
  const request = useSyncExternalStore(
    subscribe,
    () => requests,
    () => 0,
  );
  const router = useRouter();
  const queryClient = useQueryClient();
  const [tour, setTour] = useState<Tour | null>(null);
  const [index, setIndex] = useState(0);
  // The step whose target has been looked for (null while moving to the next one).
  const [readyFor, setReadyFor] = useState<number | null>(null);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [paused, setPaused] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const focusBack = useRef<{ el: HTMLElement | null; selector: string | null }>({
    el: null,
    selector: null,
  });
  const rememberFocus = () => {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement) || el === document.body || el.closest("[data-guided-tour]"))
      return;
    const label = el.getAttribute("aria-label");
    const testId = el.getAttribute("data-testid");
    focusBack.current = {
      el,
      selector: testId
        ? `[data-testid="${CSS.escape(testId)}"]`
        : label
          ? `[aria-label="${CSS.escape(label)}"]`
          : null,
    };
  };
  const reduced = typeof window !== "undefined" && prefersReducedMotion();

  // A start request: work out the steps (with or without a class) and begin.
  useEffect(() => {
    if (!request) return;
    let cancelled = false;
    rememberFocus();
    const returnTo = router.state.location.href;
    void firstClassId(queryClient).then((classId) => {
      if (cancelled) return;
      setTour({ steps: buildTourSteps(!!classId), classId, returnTo });
      setIndex(0);
      setReadyFor(null);
      setTarget(null);
      setRect(null);
    });
    return () => {
      cancelled = true;
    };
  }, [request, router, queryClient]);

  const step = tour?.steps[index] ?? null;

  // Each step: go to its page, switch tab, then wait for its target (or show it centred).
  useEffect(() => {
    if (!tour || !step) return;
    setReadyFor(null);
    setTarget(null);
    const path = pathOfPage(step.page, tour.classId);
    const here = router.state.location.pathname;
    if (pageOfPath(here) !== step.page || (step.page === "class" && here !== path)) {
      void router.navigate({ to: path });
    }
    const started = Date.now();
    let tabPressed = !step.tab;
    let timer: ReturnType<typeof setTimeout>;
    const look = () => {
      const onPage = router.state.location.pathname === path;
      if (onPage && !otherDialogOpen()) {
        // Switch tab first; look for the target from the next check (once it has rendered).
        const switching = !tabPressed && (tabPressed = pressTab(step.tab!));
        const el = tabPressed && !switching ? findTarget(step) : null;
        if (el || (!switching && !step.targets?.length) || Date.now() - started > WAIT_MS) {
          if (el) el.scrollIntoView({ block: "center", inline: "nearest" });
          setTarget(el);
          setReadyFor(index);
          return;
        }
      }
      timer = setTimeout(look, 120);
    };
    timer = setTimeout(look, 60);
    return () => clearTimeout(timer);
  }, [tour, step, index, router]);

  // Keep the spotlight on the target (scrolling, resizing, layout changes) and pause while
  // another dialog is open.
  useEffect(() => {
    if (!tour) return;
    let raf = 0;
    // undefined: measure on the first frame even when there is no target (clears the last one).
    let last: Rect | null | undefined = undefined;
    let lastCheck = 0;
    const tick = (t: number) => {
      if (t - lastCheck > 250) {
        lastCheck = t;
        setPaused(otherDialogOpen());
      }
      let next: Rect | null = null;
      if (target?.isConnected) {
        const r = target.getBoundingClientRect();
        next = visiblePart(
          {
            top: r.top - PAD,
            left: r.left - PAD,
            width: r.width + PAD * 2,
            height: r.height + PAD * 2,
          },
          { width: window.innerWidth, height: window.innerHeight },
        );
      }
      if (last === undefined || !sameRect(next, last)) {
        last = next;
        setRect(next);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [tour, target]);

  const ready = !!tour && readyFor === index && !paused;

  // Place the tooltip next to the spotlight, always fully on screen.
  useLayoutEffect(() => {
    if (!ready || !tipRef.current) return;
    const place = () => {
      const tip = tipRef.current;
      if (!tip) return;
      const p = placeTooltip(
        rect,
        { width: tip.offsetWidth, height: tip.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      );
      setPos((prev) => (prev && prev.top === p.top && prev.left === p.left ? prev : p));
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [ready, rect, index]);

  // Focus moves into the tooltip on each step.
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      const tip = tipRef.current;
      if (tip && !tip.contains(document.activeElement)) {
        // On the first step: where focus is now (e.g. the account menu button, once the
        // menu has closed) is where it goes back to afterwards.
        if (index === 0) rememberFocus();
        (tip.querySelector<HTMLElement>("[data-tour-primary]") ?? tip).focus({
          preventScroll: true,
        });
      }
    }, 30);
    return () => clearTimeout(t);
  }, [ready, index]);

  const end = useCallback(() => {
    if (!tour) return;
    const { returnTo } = tour;
    const { el, selector } = focusBack.current;
    setTour(null);
    setPos(null);
    setTarget(null);
    void saveTourDone();
    const back = () => {
      // The same element, or (after moving between pages) the one like it on the page now.
      const to = el?.isConnected
        ? el
        : selector
          ? document.querySelector<HTMLElement>(selector)
          : null;
      to?.focus({ preventScroll: true });
    };
    if (router.state.location.href !== returnTo) {
      void router.history.push(returnTo);
      setTimeout(back, 300);
    } else setTimeout(back, 0); // after the focus trap has been removed
  }, [tour, router]);

  const go = useCallback(
    (dir: 1 | -1) => {
      if (!tour) return;
      const n = nextIndex(index, dir, tour.steps.length);
      if (n === null) end();
      else if (n !== index) setIndex(n);
    },
    [tour, index, end],
  );

  // Keyboard: Esc closes (skip), arrows move, Tab stays inside the tooltip.
  useEffect(() => {
    if (!ready) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        end();
      } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        e.stopPropagation();
        go(e.key === "ArrowRight" ? 1 : -1);
      } else if (e.key === "Tab") {
        const tip = tipRef.current;
        if (!tip) return;
        const items = [...tip.querySelectorAll<HTMLElement>("button:not([disabled])")];
        if (!items.length) return;
        const i = items.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        const n = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i + 1) % items.length;
        items[n]?.focus();
      }
    };
    const onFocusIn = (e: FocusEvent) => {
      const tip = tipRef.current;
      if (tip && e.target instanceof Node && !tip.contains(e.target)) {
        (tip.querySelector<HTMLElement>("[data-tour-primary]") ?? tip).focus({
          preventScroll: true,
        });
      }
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [ready, go, end]);

  if (!tour || !step || typeof document === "undefined") return null;
  if (paused) return null;

  const total = tour.steps.length;
  const last = index === total - 1;
  const motion = reduced
    ? ""
    : "transition-[top,left,width,height,opacity] duration-[var(--motion-slow)] ease-[var(--motion-ease-out)] motion-reduce:transition-none";

  return createPortal(
    <div data-guided-tour-root="" data-reduced-motion={reduced ? "true" : "false"}>
      {/* Blocks clicks on the page while the tour is open. */}
      <div
        className={`fixed inset-0 z-[90] ${rect && ready ? "" : "bg-black/55"}`}
        aria-hidden="true"
        data-testid="tour-backdrop"
      />
      {rect && ready && (
        <div
          className={`pointer-events-none fixed z-[91] rounded-xl ring-2 ring-white/80 ${motion}`}
          style={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.55)",
          }}
          aria-hidden="true"
          data-testid="tour-spotlight"
        />
      )}
      {ready && (
        <div
          ref={tipRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="tour-title"
          aria-describedby="tour-body"
          data-guided-tour=""
          data-testid="tour-tooltip"
          data-step={step.id}
          data-placement={rect ? "target" : "center"}
          tabIndex={-1}
          className={`fixed z-[92] w-[min(22rem,calc(100vw-24px))] rounded-xl border border-border bg-popover p-5 text-popover-foreground shadow-2xl outline-none ${reduced ? "" : "motion-rise"}`}
          style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
        >
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs font-medium text-muted-foreground" data-testid="tour-counter">
              {stepCounter(index, total)}
            </p>
            <button
              type="button"
              onClick={end}
              className="-m-1.5 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              aria-label="Close tour"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <h2 id="tour-title" className="mt-1 text-lg font-semibold leading-snug">
            {step.title}
          </h2>
          <p id="tour-body" className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {step.body}
          </p>
          <div className="mt-4 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={end}
              className="rounded-md px-2 py-1.5 text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              data-testid="tour-skip"
            >
              {last ? "Close" : "Skip tour"}
            </button>
            <div className="flex gap-2">
              {index > 0 && (
                <button
                  type="button"
                  onClick={() => go(-1)}
                  className="inline-flex h-9 items-center rounded-md border border-input bg-background px-3.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  data-testid="tour-back"
                >
                  Back
                </button>
              )}
              <button
                type="button"
                onClick={() => go(1)}
                data-tour-primary=""
                className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                data-testid="tour-next"
              >
                {last ? "Finish" : "Next"}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Kept mounted so screen readers announce each new step. */}
      <p className="sr-only" aria-live="polite" aria-atomic="true" data-testid="tour-live">
        {ready ? `Tour step ${stepCounter(index, total)}: ${step.title}.` : ""}
      </p>
    </div>,
    document.body,
  );
}
