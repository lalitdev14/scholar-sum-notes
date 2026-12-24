import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import campusDay from "@/assets/campus-day.webp";
import campusNight from "@/assets/campus-night.webp";
import { campusScene, type CampusScene } from "@/lib/campus-scene";
import { cn } from "@/lib/utils";

const PAUSED_KEY = "lectureloop:campus-paused";

// The drawing, positions, timings and colours are the product owner's "Washington Square Park"
// scene. Coordinates are in its 600 x 400 space; times are seconds; offsets start mid-loop.
const STARS = [
  [272, 21],
  [339, 50],
  [343, 105],
  [315, 87],
  [259, 30],
  [55, 66],
  [34, 99],
  [182, 173],
  [201, 170],
  [361, 75],
  [77, 24],
] as const;
const WINDOWS = [
  [317, 192],
  [338, 184],
  [335, 208],
  [373, 202],
  [361, 174],
  [386, 181],
  [296, 179],
  [349, 209],
] as const;
/** Leaves: x, y, duration, offset, colour. */
const LEAVES = [
  [480, 55, 10, 2, "#ca87ab"],
  [576, 90, 14, 7, "#9868bc"],
  [165, 143, 14, 10, "#ae82cc"],
  [416, 12, 13, 6, "#cf9b71"],
  [555, 32, 11, 1, "#b483c7"],
  [84, 130, 13, 4, "#9469aa"],
] as const;

/** What the season adds to the leaves: a shape and its colours. */
const EXTRAS = {
  petal: { path: "M-6 0C-6-5 2-5 5-2 3 0 3 1 5 3 1 5-6 4-6 0Z", colors: ["#f09cc0", "#e07fae"] },
  gold: { path: "M-7 0Q-2-6 7 0Q0 6-7 0", colors: ["#dc9a34", "#c9742c", "#e3b54e"] },
  snow: { path: "M0-2.6A2.6 2.6 0 1 1-.01-2.6Z", colors: ["currentColor"] },
  confetti: { path: "M-4-2H4V2H-4Z", colors: ["#6f3fc4", "#b68cf0", "#57068c", "#e0b64a"] },
};
/** Holiday lights: along the top of the arch, then a string to the street lamp. */
const LIGHTS = [
  ...Array.from({ length: 15 }, (_, i) => [88 + i * 16.6, 55 + i * 2.4 + (i % 2) * 5] as const),
  ...Array.from({ length: 5 }, (_, i) => {
    const t = (i + 1) / 6;
    return [321 + t * 82, 89 - t * 44 + Math.sin(t * Math.PI) * 26] as const;
  }),
];
const LIGHT_COLORS = ["#ffd98a", "#c79bff", "#ff9ec4", "#fff1cf"];
const BIRD = "M0 3Q3-1 6 3 9-1 12 3 9 1.5 6 5 3 1.5 0 3Z";

const timing = (duration: number, offset: number) => ({
  animationDuration: `${duration}s`,
  animationDelay: `${-offset}s`,
});

function useScene(): CampusScene | null {
  // Set after the first paint: the server doesn't draw a time of day.
  const [scene, setScene] = useState<CampusScene | null>(null);
  useEffect(() => {
    const update = () => setScene(campusScene(new Date()));
    update();
    const timer = setInterval(update, 60_000);
    return () => clearInterval(timer);
  }, []);
  return scene;
}

/**
 * A student taking notes by the Washington Square arch: by day in the Light theme, by night in
 * Dark. CSS picks the picture from the `dark` class on <html>, so it is right from the first
 * paint and changes with the theme button or the device setting. The hidden one is lazy, so it
 * isn't downloaded until it's needed. Both have a see-through background.
 *
 * It follows New York's time and season (`campus-scene.ts`): the light, clouds and birds are
 * behind the drawing, whose sky is see-through; leaves, petals, snow, stars, windows and the
 * street lamp are over it (`campus-*` in styles.css). The button pauses the movement, remembered
 * on this device; it starts paused for people who ask their device for less motion.
 */
export function CampusPicture({
  className,
  withBanner = true,
}: {
  className?: string;
  /** False leaves out the NYU banner on the street lamp. */
  withBanner?: boolean;
}) {
  const [paused, setPaused] = useState(false);
  const scene = useScene();
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(PAUSED_KEY);
    } catch {
      // Private mode: nothing is remembered.
    }
    setPaused(
      saved ? saved === "1" : window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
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
  const picture = cn(
    "h-auto w-full motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500",
    !withBanner && "campus-no-banner",
  );
  const shared = { alt: "", width: 1200, height: 800, loading: "lazy", draggable: false } as const;
  return (
    <figure className={className} data-testid="campus-picture" data-paused={paused || undefined}>
      <div
        className="campus-art pointer-events-none relative select-none overflow-hidden"
        data-day={scene?.day}
        data-night={scene?.night}
        data-season={scene?.season}
        data-event={scene?.event ?? undefined}
      >
        {scene && (
          <div className="campus-motion absolute inset-0" aria-hidden="true">
            <span className="campus-light" />
            {scene.day === "sunset" && <span className="campus-lamp-day dark:hidden" />}
            <span className="campus-sky dark:hidden">
              {scene.day === "morning" || scene.day === "afternoon" ? (
                <>
                  <span className="campus-cloud" />
                  <span className="campus-cloud campus-cloud-2" />
                </>
              ) : (
                scene.day === "sunrise" &&
                [0, 1, 2].map((i) => (
                  <svg
                    key={i}
                    viewBox="0 -1 12 7"
                    className="campus-bird"
                    style={{
                      top: `${22 + i * 16}%`,
                      width: 13 - i * 2,
                      animationDelay: `${-4 - i * 1.6}s`,
                    }}
                  >
                    <path d={BIRD} />
                  </svg>
                ))
              )}
            </span>
          </div>
        )}
        <img {...shared} src={campusDay} className={cn(picture, "relative dark:hidden")} />
        <img {...shared} src={campusNight} className={cn(picture, "relative hidden dark:block")} />
        {scene && <Foreground scene={scene} />}
      </div>
      <figcaption className="flex items-center justify-end gap-1 pr-2 text-xs text-home-muted">
        Washington Square Park
        <button
          type="button"
          onClick={toggle}
          aria-label={paused ? "Play the picture's animation" : "Pause the picture's animation"}
          title={paused ? "Play" : "Pause"}
          data-testid="campus-pause"
          className="grid h-8 w-8 place-items-center rounded-full transition-colors hover:bg-home-icon-bg hover:text-home-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-campus-ink max-sm:h-10 max-sm:w-10"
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

/** Everything that moves in front of the drawing. */
function Foreground({ scene }: { scene: CampusScene }) {
  const extra =
    scene.event === "graduation"
      ? "confetti"
      : ({ spring: "petal", summer: null, autumn: "gold", winter: "snow" } as const)[scene.season];
  return (
    <svg
      viewBox="0 0 600 400"
      className="campus-motion absolute inset-0 h-full w-full"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="campus-glow">
          <stop stopColor="#fff7bb" />
          <stop offset=".23" stopColor="#ffb654" stopOpacity=".55" />
          <stop offset="1" stopColor="#ff944d" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g className="hidden dark:block">
        <circle className="campus-lamp" cx="397" cy="87" r="53" fill="url(#campus-glow)" />
        <g fill="#fff0ac">
          {STARS.map(([x, y], i) => (
            <g key={i} transform={`translate(${x} ${y})`}>
              <path
                className="campus-star"
                style={timing(3.8 + (i % 4), 1.6 * i)}
                d="M0-5Q.4-.6 4 0Q.5.6 0 5Q-.5.5-4 0Q-.5-.6 0-5"
              />
            </g>
          ))}
        </g>
        <g fill="#ffdd98">
          {WINDOWS.map(([x, y], i) => (
            <rect
              key={i}
              className="campus-window"
              style={timing(9 + (i % 4), 2.2 * i)}
              x={x}
              y={y}
              width="3.2"
              height="5.5"
              rx=".8"
            />
          ))}
        </g>
      </g>
      {scene.event === "christmas" &&
        LIGHTS.map(([x, y], i) => (
          <circle
            key={i}
            className="campus-bulb"
            style={{ color: LIGHT_COLORS[i % 4], ...timing(4 + (i % 4) * 0.9, i * 1.3) }}
            cx={x}
            cy={y}
            r="2.4"
          />
        ))}
      {LEAVES.map(([x, y, duration, offset, color], i) => (
        <g key={i} transform={`translate(${x} ${y})`} color={color}>
          <g className="campus-leaf" style={timing(duration, offset)}>
            <path
              className="campus-tumble"
              style={timing(3.6, offset)}
              d="M-7 0Q-2-6 7 0Q0 6-7 0M-6 0L-10-1"
              strokeWidth=".6"
              stroke="currentColor"
              fill="currentColor"
            />
          </g>
        </g>
      ))}
      {extra &&
        Array.from({ length: extra === "gold" || extra === "petal" ? 8 : 22 }, (_, i) => {
          const { path, colors } = EXTRAS[extra];
          // Petals and golden leaves come off the tree; snow and confetti fall everywhere.
          const fromTree = extra === "gold" || extra === "petal";
          const x = fromTree ? 380 + ((i * 67) % 200) : 24 + ((i * 131) % 560);
          const y = fromTree ? 10 + ((i * 29) % 90) : 10 + ((i * 53) % 130);
          return (
            <g key={i} transform={`translate(${x} ${y})`} data-extra={extra}>
              <g className="campus-leaf" style={timing(10 + (i % 5), (i * 3.7) % 14)}>
                <path
                  className={extra === "snow" ? undefined : "campus-tumble"}
                  style={timing(3.6, i * 0.7)}
                  d={path}
                  fill={colors[i % colors.length]}
                />
              </g>
            </g>
          );
        })}
      {scene.season === "summer" && (
        <g className="dark:hidden" fill="#b06fd8">
          {[
            [84, 300, 0],
            [318, 262, 6],
          ].map(([x, y, offset]) => (
            <g key={x} transform={`translate(${x} ${y})`}>
              <g className="campus-butterfly" style={timing(14, offset!)}>
                <path
                  className="campus-wings"
                  d="M7 5C5-1 0-1 1 3 1 5 4 5 7 5 4 5 2 9 4 9.5 6 9.5 7 7 7 5 7 7 8 9.5 10 9.5 12 9 10 5 7 5 10 5 13 5 13 3 14-1 9-1 7 5Z"
                />
              </g>
            </g>
          ))}
        </g>
      )}
    </svg>
  );
}
