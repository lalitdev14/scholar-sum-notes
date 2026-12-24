import { useEffect, useState, type CSSProperties } from "react";
import { Pause, Play } from "lucide-react";
import campusDay from "@/assets/campus-day.webp";
import campusNight from "@/assets/campus-night.webp";
import { cn } from "@/lib/utils";

const PAUSED_KEY = "lectureloop:campus-paused";

// Positions are percentages of the picture; times are seconds. Negative delays start mid-loop.
/** Night sky: left, top, size (px), duration, delay. */
const STARS = [
  [5, 13, 9, 4.2, -1],
  [10, 5, 6, 5.1, -3],
  [57, 5, 7, 4.6, -2],
  [62, 14, 10, 3.8, -0.5],
  [65, 24, 7, 5.4, -4],
  [59, 27, 6, 4.4, -2.6],
  [63, 6, 6, 6, -1.7],
  [35, 44, 7, 4.9, -3.4],
  [40, 50, 6, 5.6, -0.9],
] as const;
/** Leaves from the tree: left, top, size (px), sideways and downward travel (%), duration, delay. */
const LEAVES = [
  [74, 12, 13, -260, 1300, 13, -2],
  [82, 24, 11, -420, 1500, 16, -9],
  [66, 9, 11, -520, 1700, 18, -5],
  [90, 32, 13, -620, 1100, 15, -12],
  [78, 6, 10, -900, 1900, 20, -16],
] as const;

/**
 * A student taking notes by the Washington Square arch: by day in the Light theme, by night in
 * Dark. CSS picks the picture from the `dark` class on <html>, so it is right from the first
 * paint and changes with the theme button or the device setting. The hidden one is lazy, so it
 * isn't downloaded until it's needed. Both have a see-through background.
 *
 * Leaves drift over it, and at night the stars twinkle and the street lamp glows (`campus-*` in
 * styles.css). The button pauses that, remembered on this device; nothing moves for people who
 * ask their device for less motion.
 */
export function CampusPicture({ className }: { className?: string }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    try {
      setPaused(localStorage.getItem(PAUSED_KEY) === "1");
    } catch {
      // Private mode: it just plays.
    }
  }, []);
  function toggle() {
    const next = !paused;
    setPaused(next);
    try {
      localStorage.setItem(PAUSED_KEY, next ? "1" : "0");
    } catch {
      // Still pauses for this page.
    }
  }
  const picture =
    "h-auto w-full motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500";
  const shared = { alt: "", width: 562, height: 386, loading: "lazy", draggable: false } as const;
  return (
    <figure className={className} data-testid="campus-picture" data-paused={paused || undefined}>
      <div className="pointer-events-none relative select-none overflow-hidden">
        <img {...shared} src={campusDay} className={cn(picture, "dark:hidden")} />
        <img {...shared} src={campusNight} className={cn(picture, "hidden dark:block")} />
        <div className="campus-motion absolute inset-0" aria-hidden="true">
          <span className="campus-glow hidden dark:block" />
          {STARS.map(([left, top, size, duration, delay]) => (
            <svg
              key={`${left}-${top}`}
              viewBox="0 0 10 10"
              className="campus-star hidden dark:block"
              style={{
                left: `${left}%`,
                top: `${top}%`,
                width: size,
                animationDuration: `${duration}s`,
                animationDelay: `${delay}s`,
              }}
            >
              <path d="M5 0Q5.400 4.600 10 5 5.400 5.400 5 10 4.600 5.400 0 5 4.600 4.600 5 0Z" />
            </svg>
          ))}
          {LEAVES.map(([left, top, size, x, y, duration, delay]) => (
            <svg
              key={`${left}-${top}`}
              viewBox="0 0 12 8"
              className="campus-leaf"
              style={
                {
                  left: `${left}%`,
                  top: `${top}%`,
                  width: size,
                  animationDuration: `${duration}s`,
                  animationDelay: `${delay}s`,
                  "--leaf-x": `${x}%`,
                  "--leaf-y": `${y}%`,
                } as CSSProperties
              }
            >
              <path d="M0 4C3 0 8 0 12 3 9 8 3 8 0 4Z" />
            </svg>
          ))}
        </div>
      </div>
      <figcaption className="flex items-center justify-end gap-1 pr-2 text-xs text-home-muted">
        Washington Square Park
        <button
          type="button"
          onClick={toggle}
          aria-label={paused ? "Play the picture's animation" : "Pause the picture's animation"}
          title={paused ? "Play" : "Pause"}
          data-testid="campus-pause"
          className="grid h-8 w-8 place-items-center rounded-full transition-colors hover:bg-home-icon-bg hover:text-home-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-campus-ink motion-reduce:hidden max-sm:h-10 max-sm:w-10"
        >
          {paused ? (
            <Play className="h-3 w-3 fill-current" aria-hidden="true" />
          ) : (
            <Pause className="h-3 w-3 fill-current" aria-hidden="true" />
          )}
        </button>
      </figcaption>
    </figure>
  );
}
