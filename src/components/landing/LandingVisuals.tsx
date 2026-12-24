import { useEffect, useState } from "react";
import {
  BellRing,
  CalendarClock,
  Check,
  ChevronLeft,
  CloudOff,
  Eraser,
  FileDown,
  FileText,
  Highlighter,
  Lock,
  MousePointer2,
  PenLine,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
} from "lucide-react";
import { SplitFlap } from "@/components/SplitFlap";
import { headingFont } from "@/lib/bold-theme";

/*
 * Inline CSS/SVG pictures for the public landing page. They are drawn from the app's real UI
 * (class page header and timer, notes tabs, slides with pen/highlighter/laser, summary) but hold
 * no real data. All motion stops with "reduce motion".
 */

const VISUAL_CSS = `
@keyframes ll-comet{from{stroke-dashoffset:128}to{stroke-dashoffset:0}}
@keyframes ll-dot{0%,100%{transform:scale(1);opacity:.95}50%{transform:scale(1.35);opacity:.6}}
@keyframes ll-bar{0%,100%{transform:scaleY(.35)}50%{transform:scaleY(1)}}
@keyframes ll-write{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
.ll-comet{stroke-dasharray:28 100;animation:ll-comet 2.6s cubic-bezier(.45,0,.25,1) infinite}
.ll-laser-dot{transform-box:fill-box;transform-origin:center;animation:ll-dot 1.3s ease-in-out infinite}
.ll-bar{transform-origin:center;animation:ll-bar 1.1s ease-in-out infinite}
.ll-ink{stroke-dasharray:1;stroke-dashoffset:0}
@media (prefers-reduced-motion:no-preference){.ll-ink{animation:ll-write 1.6s .3s cubic-bezier(.65,0,.35,1) backwards}}
@media (prefers-reduced-motion:reduce){.ll-comet{animation:none;stroke-dasharray:none;opacity:.55}.ll-laser-dot,.ll-bar{animation:none}}
`;

export function LandingVisualStyles() {
  return (
    <style href="lectureloop-landing-visuals" precedence="default">
      {VISUAL_CSS}
    </style>
  );
}

/** True while the visitor asks for reduced motion. */
function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);
  return reduced;
}

/** A demo countdown (mm:ss) that loops; frozen with reduced motion. Same first value on the server. */
function useDemoCountdown(startSeconds: number) {
  const reduced = useReducedMotion();
  const [left, setLeft] = useState(startSeconds);
  useEffect(() => {
    if (reduced) return;
    const t = setInterval(() => setLeft((s) => (s <= 1 ? startSeconds : s - 1)), 1000);
    return () => clearInterval(t);
  }, [reduced, startSeconds]);
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

/* ------------------------------------------------------------------ hero card */

/** Hero picture: the home "Next lecture" card with split-flap digits, and a reminder. */
export function HeroNextLecture() {
  const value = useDemoCountdown(14 * 60 + 52);
  return (
    <div
      className="relative mx-auto w-full max-w-md lg:max-w-none"
      role="img"
      aria-label="Example of the LectureLoop home page: a Next lecture card counting down to Introduction to Psychology, and a reminder that class starts in 15 minutes."
    >
      <div className="rounded-[1.5rem] bg-bold-panel dark:ring-1 dark:ring-white/10 p-5 text-white shadow-[0_40px_90px_-45px_rgba(13,13,18,0.7)] sm:p-7">
        <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/60">
          <CalendarClock className="h-4 w-4 text-[#d6ff5c]" aria-hidden="true" />
          Next lecture
        </p>
        <p className="mt-3 text-base font-semibold sm:text-lg" style={headingFont}>
          Introduction to Psychology starts in
        </p>
        <div className="mt-3">
          <SplitFlap value={value} />
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2 text-[11px] text-white/70">
          {[
            ["Mon & Wed", "Lecture"],
            ["9:30 – 10:45 am", "New York time"],
          ].map(([a, b]) => (
            <span key={a} className="rounded-xl bg-white/[0.07] px-3 py-2 leading-tight">
              <span className="block font-semibold text-white">{a}</span>
              {b}
            </span>
          ))}
        </div>
      </div>
      <div className="relative -mt-6 ml-auto mr-3 flex w-[17rem] max-w-[88%] items-start gap-3 rounded-2xl bg-bold-block p-3.5 text-bold-ink shadow-[0_24px_50px_-28px_rgba(13,13,18,0.55)] ring-1 ring-black/5 sm:mr-6 dark:ring-white/10">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#6d4aff] text-white">
          <BellRing className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 text-sm leading-snug">
          <span className="block font-semibold">Class starts in 15 min</span>
          <span className="text-bold-muted">Introduction to Psychology</span>
        </span>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- class page preview */

function SlideArt() {
  // A lecture slide (always white, like the real PDF/PowerPoint pages) with the student's pen
  // notes, a highlight and a laser trail on top.
  return (
    <svg viewBox="0 0 480 290" className="block h-auto w-full" aria-hidden="true">
      <defs>
        <linearGradient
          id="ll-laser-grad"
          x1="250"
          y1="0"
          x2="446"
          y2="0"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#ff3b30" stopOpacity="0" />
          <stop offset="1" stopColor="#ff3b30" stopOpacity="1" />
        </linearGradient>
      </defs>
      <rect width="480" height="290" rx="6" fill="#ffffff" />
      <rect x="0" y="0" width="480" height="6" fill="#57068c" />
      <text x="28" y="44" fontSize="11" fill="#6f6f7c" fontFamily="DM Sans, system-ui, sans-serif">
        PSYCH-UA 1 · Memory
      </text>
      <text
        x="28"
        y="72"
        fontSize="22"
        fontWeight="700"
        fill="#16161d"
        fontFamily="Lora, Georgia, serif"
      >
        Three stages of memory
      </text>
      {[
        { x: 28, label: "Encoding", sub: "getting it in" },
        { x: 178, label: "Storage", sub: "keeping it" },
        { x: 328, label: "Retrieval", sub: "getting it out" },
      ].map((b, i) => (
        <g key={b.label}>
          <rect x={b.x} y="100" width="124" height="46" rx="8" fill="#f1edff" />
          <text
            x={b.x + 62}
            y="121"
            textAnchor="middle"
            fontSize="14"
            fontWeight="700"
            fill="#2a2140"
            fontFamily="DM Sans, system-ui, sans-serif"
          >
            {b.label}
          </text>
          <text
            x={b.x + 62}
            y="137"
            textAnchor="middle"
            fontSize="10"
            fill="#6f6f7c"
            fontFamily="DM Sans, system-ui, sans-serif"
          >
            {b.sub}
          </text>
          {i < 2 && (
            <path
              d={`M${b.x + 128} 123 h18 m-6 -5 l6 5 l-6 5`}
              stroke="#9d93c4"
              strokeWidth="2"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </g>
      ))}
      {[178, 196, 214].map((y, i) => (
        <rect key={y} x="28" y={y} width={[300, 250, 210][i]} height="7" rx="3.5" fill="#e6e6ee" />
      ))}
      {/* highlighter stroke over the first line */}
      <rect x="24" y="172" width="190" height="18" rx="3" fill="#d6ff5c" opacity="0.65" />
      {/* the student's pen notes */}
      <g
        fill="none"
        stroke="#6d4aff"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* circle around Storage */}
        <path
          className="ll-ink"
          pathLength={1}
          d="M236 94c-40 -4 -68 8 -66 30c2 22 40 32 80 28c38 -4 56 -18 50 -34c-6 -14 -32 -24 -70 -22"
        />
        {/* arrow + "STM ≈ 20 s!" */}
        <path className="ll-ink" pathLength={1} d="M300 160c14 14 30 22 52 24" />
        <path className="ll-ink" pathLength={1} d="M344 176l9 8l-11 4" />
        <path
          className="ll-ink"
          pathLength={1}
          d="M362 196c-6 -6 -14 -2 -12 4c2 6 12 6 12 12c0 7 -10 8 -14 3 M372 192v24 M366 196h14 M386 216v-22l8 14l8 -14v22 M409 202h12 M409 210h12 M428 196c8 -4 14 2 10 8l-10 12h14 M452 196c-8 0 -10 20 0 20c10 0 8 -20 0 -20"
          strokeWidth="2.2"
        />
        {/* underline */}
        <path className="ll-ink" pathLength={1} d="M30 238c60 4 130 2 196 -4" />
      </g>
      {/* laser pointer trail */}
      <g fill="none" strokeLinecap="round">
        <path
          d="M250 272c30 -2 52 -14 82 -16c30 -2 50 10 74 8c18 -2 30 -8 40 -14"
          stroke="url(#ll-laser-grad)"
          strokeWidth="9"
          opacity="0.18"
        />
        <path
          className="ll-comet"
          pathLength={100}
          d="M250 272c30 -2 52 -14 82 -16c30 -2 50 10 74 8c18 -2 30 -8 40 -14"
          stroke="url(#ll-laser-grad)"
          strokeWidth="3.5"
        />
      </g>
      <circle cx="446" cy="250" r="9" fill="#ff3b30" opacity="0.25" className="ll-laser-dot" />
      <circle cx="446" cy="250" r="4.5" fill="#ff3b30" />
    </svg>
  );
}

const TOOL_ICONS = [
  { Icon: PenLine, label: "Pen", on: true },
  { Icon: Highlighter, label: "Highlighter", on: false },
  { Icon: MousePointer2, label: "Laser", on: false },
  { Icon: Eraser, label: "Eraser", on: false },
];

/** The class page: subject header with the flip class timer, slides and notes, AI summary. */
export function ClassPagePreview() {
  return (
    <div
      className="overflow-hidden rounded-[1.75rem] bg-bold-block shadow-[0_50px_120px_-60px_rgba(13,13,18,0.55)] ring-1 ring-black/5 dark:ring-white/10"
      role="img"
      aria-label="Example LectureLoop class page for Introduction to Psychology: a header with the split-flap class timer, a lecture slide with handwritten pen notes, a highlight and a laser pointer trail, typed notes under Type, Handwrite and Transcribe tabs, and an AI summary of the notes with Word and PDF export."
    >
      {/* subject header */}
      <div className="flex flex-col gap-4 border-b border-bold-input-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-bold-page text-bold-muted">
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-bold-muted">PSYCH-UA 1 · Fall 2026</p>
            <p
              className="truncate text-lg font-bold tracking-tight text-bold-ink sm:text-2xl"
              style={headingFont}
            >
              Introduction to Psychology
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-2xl bg-bold-panel dark:ring-1 dark:ring-white/10 px-3 py-2 text-white">
          <SplitFlap value="10:12" size="sm" />
          <span className="h-6 w-px bg-white/15" />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-white/70">
              <SplitFlap value="33" size="sm" /> min left
            </span>
            <span className="mt-1.5 block h-1 w-24 overflow-hidden rounded-full bg-white/15">
              <span className="block h-full w-[56%] rounded-full bg-[#d6ff5c]" />
            </span>
          </span>
        </div>
      </div>

      <div className="grid gap-4 p-4 sm:p-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {/* slides */}
        <div className="min-w-0 rounded-2xl bg-bold-page p-3 sm:p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 rounded-full bg-bold-block p-1">
              {TOOL_ICONS.map(({ Icon, label, on }) => (
                <span
                  key={label}
                  className={`grid h-7 w-7 place-items-center rounded-full ${on ? "bg-bold-ink text-bold-on-ink" : "text-bold-subtle"}`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              ))}
              <span className="mx-1 h-4 w-px bg-bold-input-line" />
              {["#6d4aff", "#16161d", "#e5484d"].map((c, i) => (
                <span
                  key={c}
                  className={`h-4 w-4 rounded-full ${i === 0 ? "ring-2 ring-[#6d4aff] ring-offset-1 ring-offset-[var(--bold-block)]" : "ring-1 ring-bold-input-line"}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <span className="hidden text-xs font-medium text-bold-muted sm:inline">
              Memory.pptx · 12 / 31
            </span>
          </div>
          <div className="overflow-hidden rounded-lg shadow-[0_8px_24px_-14px_rgba(13,13,18,0.45)]">
            <SlideArt />
          </div>
        </div>

        {/* notes + summary */}
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex-1 rounded-2xl bg-bold-page p-4">
            <div className="flex gap-1 rounded-full bg-bold-block p-1 text-xs font-semibold">
              <span className="flex-1 rounded-full bg-bold-ink px-3 py-1.5 text-center text-bold-on-ink">
                Type
              </span>
              <span className="flex-1 rounded-full px-3 py-1.5 text-center text-bold-subtle">
                Handwrite
              </span>
              <span className="flex-1 rounded-full px-3 py-1.5 text-center text-bold-subtle">
                Transcribe
              </span>
            </div>
            <p className="mt-4 text-sm font-bold text-bold-ink" style={headingFont}>
              Memory — encoding, storage, retrieval
            </p>
            <ul className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-bold-body">
              <li className="flex gap-2">
                <span className="mt-[0.55em] h-1.5 w-1.5 shrink-0 rounded-full bg-[#6d4aff]" />
                Short-term memory fades in ~20 s unless rehearsed
              </li>
              <li className="flex gap-2">
                <span className="mt-[0.55em] h-1.5 w-1.5 shrink-0 rounded-full bg-[#6d4aff]" />
                Deeper processing (meaning) &gt; shallow (sound)
              </li>
              <li className="flex gap-2">
                <span className="mt-[0.55em] h-1.5 w-1.5 shrink-0 rounded-full bg-[#6d4aff]" />
                Ask in recitation: is "chunking" on the midterm?
              </li>
            </ul>
          </div>

          <div className="rounded-2xl bg-bold-panel dark:ring-1 dark:ring-white/10 p-4 text-white">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-white/70">
                <Sparkles className="h-3.5 w-3.5 text-[#d6ff5c]" aria-hidden="true" />
                AI summary of your notes
              </p>
              <span className="flex gap-1 text-[10px] font-semibold">
                <span className="rounded-full bg-white/10 px-2 py-0.5">Word</span>
                <span className="rounded-full bg-white/10 px-2 py-0.5">PDF</span>
              </span>
            </div>
            <p className="mt-2 text-sm font-semibold" style={headingFont}>
              Key ideas
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-white/80">
              Memory works in three stages. Information is lost from short-term memory within about
              20 seconds unless it is rehearsed, and meaning-based processing is remembered best.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------- feature pictures */

const chip = "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold";

export function SetupVisual() {
  return (
    <div className="space-y-2.5" aria-hidden="true">
      <div className="flex items-center justify-between gap-2 rounded-xl bg-bold-page px-3 py-2 text-xs">
        <span className="truncate font-medium text-bold-ink">College of Arts &amp; Science</span>
        <span className="text-bold-muted">▾</span>
      </div>
      <div className="flex items-center gap-2 rounded-xl border-2 border-[#6d4aff] bg-bold-block px-3 py-2 text-xs text-bold-ink">
        <Search className="h-3.5 w-3.5 text-bold-muted" />
        psychology
      </div>
      {[
        ["PSYCH-UA 1", "Introduction to Psychology", true],
        ["MATH-UA 121", "Calculus I", false],
      ].map(([code, name, added]) => (
        <div
          key={code as string}
          className="flex items-center justify-between gap-2 rounded-xl bg-bold-page px-3 py-2"
        >
          <span className="min-w-0 text-xs">
            <span className="block font-semibold text-bold-ink">{code}</span>
            <span className="block truncate text-bold-muted">{name}</span>
          </span>
          <span
            className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ${added ? "bg-[#d6ff5c] text-[#0d0d12]" : "bg-bold-block text-bold-ink"}`}
          >
            {added ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
          </span>
        </div>
      ))}
      <div className="flex items-center gap-2 rounded-xl border border-dashed border-bold-input-line px-3 py-2 text-xs font-medium text-bold-text">
        <Upload className="h-3.5 w-3.5" /> Import from Albert (.ics)
      </div>
    </div>
  );
}

export function SlidesVisual() {
  return (
    <div className="rounded-xl bg-white/[0.06] p-2.5" aria-hidden="true">
      <div className="mb-2 flex items-center gap-1">
        {TOOL_ICONS.map(({ Icon, label }, i) => (
          <span
            key={label}
            className={`grid h-7 w-7 place-items-center rounded-full ${i === 1 ? "bg-[#d6ff5c] text-[#0d0d12]" : "text-white/70"}`}
          >
            <Icon className="h-3.5 w-3.5" />
          </span>
        ))}
        <span className="ml-auto flex gap-1">
          <span className={`${chip} bg-white/10 text-white/80`}>PDF</span>
          <span className={`${chip} bg-white/10 text-white/80`}>PPTX</span>
        </span>
      </div>
      <svg viewBox="0 0 300 150" className="block h-auto w-full rounded-md" aria-hidden="true">
        <rect width="300" height="150" fill="#fff" />
        <rect x="18" y="20" width="150" height="12" rx="6" fill="#16161d" />
        <rect x="18" y="48" width="190" height="7" rx="3.5" fill="#e6e6ee" />
        <rect x="18" y="64" width="160" height="7" rx="3.5" fill="#e6e6ee" />
        <rect x="18" y="80" width="200" height="7" rx="3.5" fill="#e6e6ee" />
        <rect x="14" y="60" width="170" height="15" rx="3" fill="#d6ff5c" opacity="0.7" />
        <path
          d="M196 100c20 -24 52 -30 72 -14M222 112c12 -6 30 -6 40 2"
          stroke="#6d4aff"
          strokeWidth="2.6"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d="M24 124c40 -8 70 -2 110 -10"
          stroke="#ff3b30"
          strokeWidth="3"
          fill="none"
          strokeLinecap="round"
          opacity="0.8"
          className="ll-comet"
          pathLength={100}
        />
        <circle cx="134" cy="114" r="4" fill="#ff3b30" />
      </svg>
    </div>
  );
}

export function SummaryVisual() {
  return (
    <div className="rounded-xl bg-bold-page p-3.5" aria-hidden="true">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-bold-violet-text">
        <Sparkles className="h-3.5 w-3.5" /> Summary
      </p>
      <div className="mt-2.5 space-y-1.5">
        <span className="block h-2.5 w-2/5 rounded-full bg-bold-ink/80" />
        <span className="block h-2 w-full rounded-full bg-bold-input-line" />
        <span className="block h-2 w-11/12 rounded-full bg-bold-input-line" />
        <span className="block h-2.5 w-1/3 rounded-full bg-bold-ink/80 !mt-3" />
        <span className="block h-2 w-10/12 rounded-full bg-bold-input-line" />
      </div>
      <div className="mt-3.5 flex flex-wrap gap-1.5">
        <span className={`${chip} bg-bold-block text-bold-ink`}>
          <FileText className="h-3 w-3" /> Word
        </span>
        <span className={`${chip} bg-bold-block text-bold-ink`}>
          <FileDown className="h-3 w-3" /> PDF
        </span>
      </div>
    </div>
  );
}

const BAR_HEIGHTS = [0.45, 0.8, 0.6, 1, 0.7, 0.9, 0.5, 0.75, 0.55];

export function TranscribeVisual() {
  return (
    <div className="space-y-2.5" aria-hidden="true">
      <div className="flex items-center gap-3 rounded-full bg-[#e5484d] px-3 py-2 text-white">
        <span className="flex h-5 items-center gap-[3px]">
          {BAR_HEIGHTS.map((h, i) => (
            <span
              key={i}
              className="ll-bar block w-[3px] rounded-full bg-white"
              style={{ height: `${h * 20}px`, animationDelay: `${i * 90}ms` }}
            />
          ))}
        </span>
        <span className="text-xs font-semibold">Recording · 24:08</span>
        <span className="ml-auto h-3 w-3 rounded-[3px] bg-white" />
      </div>
      <div className="rounded-xl bg-bold-page p-3">
        <p className="flex flex-wrap items-center gap-2 text-xs font-semibold text-bold-ink">
          Memory lecture
          <span className="rounded-full bg-[#d6ff5c] px-2 py-0.5 text-[10px] font-bold text-[#0d0d12]">
            Improved from audio
          </span>
        </p>
        <p className="mt-1.5 text-[12px] leading-relaxed text-bold-body">
          "…so rehearsal keeps an item in short-term memory, and meaning is what moves it into
          long-term storage."
        </p>
      </div>
    </div>
  );
}

export function RemindersVisual() {
  return (
    <div className="space-y-2.5" aria-hidden="true">
      <div className="rounded-xl bg-white/[0.06] p-3">
        <p className="text-[11px] font-semibold text-white/60">Calculus I starts in</p>
        <div className="mt-2">
          <SplitFlap value="00:42:10" size="sm" />
        </div>
      </div>
      {["15", "5"].map((m) => (
        <div
          key={m}
          className="flex items-center gap-2.5 rounded-xl bg-white/[0.06] px-3 py-2 text-xs text-white/85"
        >
          <BellRing className="h-3.5 w-3.5 shrink-0 text-[#d6ff5c]" />
          Reminder {m} minutes before class
        </div>
      ))}
    </div>
  );
}

export function OfflineVisual() {
  return (
    <div className="space-y-2.5" aria-hidden="true">
      <div className="flex items-center gap-2 rounded-full bg-bold-page px-3 py-1.5 text-xs font-semibold text-bold-ink">
        <CloudOff className="h-3.5 w-3.5 text-bold-muted" /> Offline · saved on this device
      </div>
      {["Notes edited", "Slide handwriting", "Memory.pdf"].map((t) => (
        <div
          key={t}
          className="flex items-center justify-between gap-2 rounded-xl bg-bold-page px-3 py-2 text-xs"
        >
          <span className="font-medium text-bold-ink">{t}</span>
          <span className="flex items-center gap-1 text-bold-muted">
            <RefreshCw className="h-3 w-3" /> waiting to sync
          </span>
        </div>
      ))}
    </div>
  );
}

export function PrivateVisual() {
  return (
    <div className="flex items-center gap-4" aria-hidden="true">
      <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-[#d6ff5c] text-[#0d0d12]">
        <Lock className="h-6 w-6" />
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-center justify-between rounded-xl bg-white/[0.07] px-3 py-2 text-xs">
          <span className="font-medium text-white">My notes</span>
          <span className="text-white/60">Only you</span>
        </div>
        <div className="flex items-center justify-between rounded-xl bg-white/[0.07] px-3 py-2 text-xs">
          <span className="font-medium text-white">My summaries</span>
          <span className="text-white/60">Only you</span>
        </div>
      </div>
    </div>
  );
}
