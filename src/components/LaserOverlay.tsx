import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type RefObject,
} from "react";
import { cn } from "@/lib/utils";
import { prefersReducedMotion } from "@/lib/motion";
import {
  LASER_COLORS,
  LASER_COLOR_KEY,
  addPoint,
  endStroke,
  glowPulse,
  laserColorValue,
  laserKeyAction,
  laserLife,
  parseLaserColor,
  pruneStrokes,
  startStroke,
  taperedSegments,
  visibleTrail,
  type LaserColorId,
  type LaserStroke,
} from "@/lib/laser";

/** Something with client coordinates (a pointer event or one of its coalesced events). */
type ClientPoint = { clientX: number; clientY: number };

export type LaserOverlayHandle = {
  /** Starts a trail for this pointer. */
  down: (pointerId: number, p: ClientPoint) => void;
  /** Extends this pointer's trail (pass coalesced events for smoothness). */
  move: (pointerId: number, pts: readonly ClientPoint[]) => void;
  /** Ends this pointer's trail; it then retracts into the tip on its own. */
  up: (pointerId: number) => void;
  /** Ends every trail in progress (e.g. a second finger started a pinch). */
  cancel: () => void;
  /** Shows the hover dot (mouse/pen hovering, no button down). */
  hover: (p: ClientPoint) => void;
  hideHover: () => void;
};

/**
 * Laser pointer overlay: a transparent canvas over a slide or page that draws glowing
 * trails that retract from the tail like a snake. It never takes pointer events itself (the host forwards them), so the
 * content underneath keeps its own scrolling, zoom and pinch handling. Nothing drawn here is
 * ever part of the page: it isn't saved, exported, synced or added to undo history.
 */
export const LaserOverlay = forwardRef<
  LaserOverlayHandle,
  { color: LaserColorId; className?: string }
>(function LaserOverlay({ color, className }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokesRef = useRef<LaserStroke[]>([]);
  const byPointer = useRef(new Map<number, LaserStroke>());
  const hoverRef = useRef<{ x: number; y: number } | null>(null);
  const rafRef = useRef(0);
  const idRef = useRef(0);
  const colorRef = useRef(laserColorValue(color));
  colorRef.current = laserColorValue(color);
  const reducedRef = useRef(false);

  const toLocal = (p: ClientPoint) => {
    const r = canvasRef.current?.getBoundingClientRect();
    return r ? { x: p.clientX - r.left, y: p.clientY - r.top } : { x: p.clientX, y: p.clientY };
  };

  const frame = useCallback(() => {
    rafRef.current = 0;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    const now = performance.now();
    const reduced = reducedRef.current;
    const life = laserLife(reduced);
    strokesRef.current = pruneStrokes(strokesRef.current, now, life);
    const pulse = glowPulse(now, reduced);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const s of strokesRef.current) {
      const trail = visibleTrail(s.points, now, life);
      const segs = taperedSegments(trail);
      // Tapered "snake", segment by segment from tail to head: a soft glow, the coloured
      // beam, then a bright core. Each layer is drawn whole before the next.
      const layer = (style: string, widthMul: number, alphaMul: number) => {
        ctx.strokeStyle = style;
        for (const g of segs) {
          ctx.globalAlpha = g.alpha * alphaMul;
          ctx.lineWidth = g.width * widthMul;
          ctx.beginPath();
          ctx.moveTo(g.x0, g.y0);
          ctx.quadraticCurveTo(g.cx, g.cy, g.x1, g.y1);
          ctx.stroke();
        }
      };
      if (segs.length) {
        layer(s.color, 2.6 + (reduced ? 0 : pulse * 0.6), 0.18);
        layer(s.color, 1, 1);
        layer("rgba(255,255,255,0.85)", 0.35, 0.9);
      }
      // The head keeps its glowing dot: full while held, then fading with the last point.
      const headK = trail.length ? trail[trail.length - 1]!.k : 0;
      const headA = s.active ? 1 : headK;
      const head = s.points[s.points.length - 1];
      if (head && headA > 0) drawDot(ctx, head.x, head.y, s.color, headA, pulse, reduced);
    }
    const hov = hoverRef.current;
    if (hov && byPointer.current.size === 0) {
      drawDot(ctx, hov.x, hov.y, colorRef.current, 1, pulse, reduced);
    }
    ctx.globalAlpha = 1;
    // Keep animating only while something is on screen.
    if (strokesRef.current.length || hoverRef.current) {
      rafRef.current = requestAnimationFrame(frame);
    }
  }, []);

  const kick = useCallback(() => {
    if (!rafRef.current) rafRef.current = requestAnimationFrame(frame);
  }, [frame]);

  useEffect(() => {
    reducedRef.current = prefersReducedMotion();
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const onChange = () => (reducedRef.current = mq?.matches ?? false);
    mq?.addEventListener?.("change", onChange);
    return () => {
      mq?.removeEventListener?.("change", onChange);
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    };
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      down(pointerId, p) {
        const { x, y } = toLocal(p);
        const prev = byPointer.current.get(pointerId);
        if (prev) endStroke(prev, performance.now());
        const s = startStroke(++idRef.current, colorRef.current, x, y, performance.now());
        byPointer.current.set(pointerId, s);
        strokesRef.current.push(s);
        hoverRef.current = null;
        kick();
      },
      move(pointerId, pts) {
        const s = byPointer.current.get(pointerId);
        if (!s) return;
        const now = performance.now();
        for (const p of pts) {
          const { x, y } = toLocal(p);
          addPoint(s, x, y, now);
        }
        kick();
      },
      up(pointerId) {
        const s = byPointer.current.get(pointerId);
        if (!s) return;
        byPointer.current.delete(pointerId);
        endStroke(s, performance.now());
        kick();
      },
      cancel() {
        const now = performance.now();
        for (const s of byPointer.current.values()) endStroke(s, now);
        byPointer.current.clear();
        kick();
      },
      hover(p) {
        hoverRef.current = toLocal(p);
        kick();
      },
      hideHover() {
        if (!hoverRef.current) return;
        hoverRef.current = null;
        kick();
      },
    }),
    [kick],
  );

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      data-testid="laser-overlay"
      className={cn("pointer-events-none absolute inset-0 h-full w-full", className)}
    />
  );
});

function drawDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  alpha: number,
  pulse: number,
  reduced: boolean,
) {
  ctx.globalAlpha = alpha;
  ctx.shadowColor = color;
  ctx.shadowBlur = 16 + (reduced ? 0 : pulse * 10);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.beginPath();
  ctx.arc(x, y, 2, 0, Math.PI * 2);
  ctx.fill();
}

/* ---------------------------------------------------------------- colour */

const COLOR_EVENT = "lectureloop:laser-color";

/** The laser colour, remembered on this device and shared by every laser on the page. */
export function useLaserColor(): [LaserColorId, (c: LaserColorId) => void] {
  const [color, setColorState] = useState<LaserColorId>("red");
  useEffect(() => {
    try {
      setColorState(parseLaserColor(localStorage.getItem(LASER_COLOR_KEY)));
    } catch {
      /* private mode */
    }
    const onChange = (e: Event) => setColorState(parseLaserColor((e as CustomEvent).detail));
    window.addEventListener(COLOR_EVENT, onChange);
    return () => window.removeEventListener(COLOR_EVENT, onChange);
  }, []);
  const setColor = useCallback((c: LaserColorId) => {
    setColorState(c);
    try {
      localStorage.setItem(LASER_COLOR_KEY, c);
    } catch {
      /* private mode */
    }
    window.dispatchEvent(new CustomEvent(COLOR_EVENT, { detail: c }));
  }, []);
  return [color, setColor];
}

export function LaserColorRadios({
  value,
  onChange,
  size = "md",
}: {
  value: LaserColorId;
  onChange: (c: LaserColorId) => void;
  size?: "sm" | "md";
}) {
  return (
    <div className="flex items-center gap-1" role="radiogroup" aria-label="Laser colour">
      {LASER_COLORS.map((c) => (
        <button
          key={c.id}
          type="button"
          role="radio"
          aria-checked={value === c.id}
          aria-label={`Laser colour ${c.label}`}
          title={c.label}
          onClick={() => onChange(c.id)}
          className={cn(
            "grid place-items-center rounded-full",
            size === "sm" ? "h-7 w-7 max-sm:h-10 max-sm:w-10" : "h-8 w-8 max-sm:h-10 max-sm:w-10",
          )}
        >
          <span
            className={cn(
              "block rounded-full border border-black/10 transition-transform",
              size === "sm" ? "h-4 w-4" : "h-5 w-5",
              value === c.id &&
                "scale-110 ring-2 ring-primary ring-offset-2 ring-offset-background",
            )}
            style={{ backgroundColor: c.color, boxShadow: `0 0 6px ${c.color}` }}
          />
        </button>
      ))}
    </div>
  );
}

/* --------------------------------------------------------------- hotkeys */

type HotkeyHost = {
  root: RefObject<HTMLElement | null>;
  on: () => boolean;
  toggle: () => void;
  off: () => void;
};
const hosts = new Set<HotkeyHost>();
let activeHost: HotkeyHost | null = null;
let listening = false;

const visible = (el: HTMLElement | null) => !!el && el.getClientRects().length > 0;

/** The innermost registered host containing `target` (the slides inside full screen win). */
function hostFor(target: Node | null): HotkeyHost | null {
  let best: HotkeyHost | null = null;
  for (const h of hosts) {
    const el = h.root.current;
    if (!el || !target || !el.contains(target)) continue;
    if (!best || best.root.current?.contains(el)) best = h;
  }
  return best;
}

function onPointerDown(e: PointerEvent) {
  const h = hostFor(e.target as Node | null);
  if (h) activeHost = h;
}
function onFocusIn(e: FocusEvent) {
  const h = hostFor(e.target as Node | null);
  if (h) activeHost = h;
}

function isTextField(el: EventTarget | null) {
  const t = el as HTMLElement | null;
  if (!t?.closest) return false;
  return !!t.closest(
    "input:not([type=button]):not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable=''], [contenteditable='true']",
  );
}

function onKeyDown(e: KeyboardEvent) {
  if (e.defaultPrevented || e.repeat) return;
  const shown = [...hosts].filter((h) => visible(h.root.current));
  if (!shown.length) return;
  // The laser you last used (or focused); otherwise the first one on screen.
  const target =
    (activeHost && shown.includes(activeHost) ? activeHost : null) ??
    hostFor(e.target as Node | null) ??
    shown[0]!;
  const anyOn = shown.some((h) => h.on());
  const action = laserKeyAction(e, target.on() || anyOn, isTextField(e.target));
  if (action === "toggle") {
    e.preventDefault();
    target.toggle();
  } else if (action === "off") {
    // Esc turns the laser off first (and doesn't also leave full screen).
    e.preventDefault();
    e.stopImmediatePropagation();
    if (target.on()) target.off();
    else for (const h of shown) if (h.on()) h.off();
  }
}

/**
 * `L` toggles the laser and `Esc` turns it off (outside text fields). With several lasers on
 * the page (notebook and slides), the keys go to the one last used or focused.
 */
export function useLaserHotkey(
  root: RefObject<HTMLElement | null>,
  on: boolean,
  toggle: () => void,
  off: () => void,
) {
  const latest = useRef({ on, toggle, off });
  latest.current = { on, toggle, off };
  useEffect(() => {
    const host: HotkeyHost = {
      root,
      on: () => latest.current.on,
      toggle: () => latest.current.toggle(),
      off: () => latest.current.off(),
    };
    hosts.add(host);
    if (!listening) {
      listening = true;
      // Capture phase: runs before full screen's own Esc handler.
      window.addEventListener("keydown", onKeyDown, true);
      window.addEventListener("pointerdown", onPointerDown, true);
      window.addEventListener("focusin", onFocusIn, true);
    }
    return () => {
      hosts.delete(host);
      if (activeHost === host) activeHost = null;
      if (!hosts.size && listening) {
        listening = false;
        window.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener("pointerdown", onPointerDown, true);
        window.removeEventListener("focusin", onFocusIn, true);
      }
    };
  }, [root]);
}

/* ---------------------------------------------------- standalone pointer */

/**
 * Forwards pointer events on `target` to a laser overlay while `enabled` (used by the slides
 * viewer). One finger, a pen or the mouse button draws; a second finger ends the trail so the
 * host's pinch-zoom / pan takes over; a hovering mouse or pen shows the dot.
 */
export function useLaserPointer(
  target: RefObject<HTMLElement | null>,
  overlay: RefObject<LaserOverlayHandle | null>,
  enabled: boolean,
) {
  useEffect(() => {
    const el = target.current;
    if (!el || !enabled) return;
    const touches = new Set<number>();
    let drawing: number | null = null;
    const isControl = (t: EventTarget | null) =>
      !!(t as HTMLElement | null)?.closest?.(
        "button, a, input, textarea, select, [role=dialog], [data-no-laser]",
      );
    const down = (e: PointerEvent) => {
      if (isControl(e.target)) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.pointerType === "touch") {
        touches.add(e.pointerId);
        if (touches.size > 1) {
          drawing = null;
          overlay.current?.cancel();
          return;
        }
      }
      if (drawing !== null) return;
      drawing = e.pointerId;
      e.preventDefault(); // no text selection / native drag while pointing
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* pointer already gone */
      }
      overlay.current?.down(e.pointerId, e);
    };
    const move = (e: PointerEvent) => {
      if (drawing === e.pointerId) {
        const pts = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [e];
        overlay.current?.move(e.pointerId, pts.length ? pts : [e]);
      } else if (drawing === null && e.pointerType !== "touch" && !isControl(e.target)) {
        overlay.current?.hover(e);
      } else if (isControl(e.target)) {
        overlay.current?.hideHover();
      }
    };
    const up = (e: PointerEvent) => {
      touches.delete(e.pointerId);
      if (drawing !== e.pointerId) return;
      drawing = null;
      overlay.current?.up(e.pointerId);
    };
    const leave = () => overlay.current?.hideHover();
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("lostpointercapture", up);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("lostpointercapture", up);
      el.removeEventListener("pointerleave", leave);
      overlay.current?.cancel();
      overlay.current?.hideHover();
    };
  }, [target, overlay, enabled]);
}
