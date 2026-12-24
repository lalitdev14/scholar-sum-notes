import { BrandMark } from "@/components/BrandMark";
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ChevronDown, CirclePlay, GraduationCap } from "lucide-react";
import { INK_PANEL, VIOLET, headingFont } from "@/lib/bold-theme";
import { CampusPicture } from "@/components/CampusPicture";
import { ThemeToggle } from "@/components/ThemeToggle";
import { PLANS } from "@/lib/plan-constants";
import { FREE_SUMMARIES_PER_WEEK, PRO_SUMMARIES_PER_DAY } from "@/lib/plan-usage";
import {
  ClassPagePreview,
  LandingVisualStyles,
  OfflineVisual,
  PrivateVisual,
  RemindersVisual,
  SetupVisual,
  SlidesVisual,
  SummaryVisual,
  TranscribeVisual,
} from "@/components/landing/LandingVisuals";

/**
 * The public landing page (signed-out visitors): bold and modern. High contrast, big tight
 * headings, rounded blocks on soft grey, electric violet for actions, lime accents. All
 * colours come from the bold theme tokens (src/theme.css), so the page follows Light / Dark.
 * Copy describes what the app does today; the pictures are inline CSS/SVG (no data).
 */

const container = "mx-auto w-full max-w-[100rem] px-4 sm:px-6 lg:px-10 xl:px-16";

const pill =
  "inline-flex items-center justify-center gap-2 rounded-full px-6 py-3.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2";

const sectionTitle =
  "text-[2.1rem] font-bold leading-[1.1] tracking-[-0.015em] text-balance text-bold-ink sm:text-5xl";

const eyebrow =
  "inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-bold-violet-text";

/* ------------------------------------------------------------------ header */

export function LandingHeader() {
  return (
    <header data-public-home style={{ backgroundColor: INK_PANEL }} className="text-white">
      <div className={`${container} flex items-center justify-between gap-2 py-4 sm:gap-4`}>
        <Link
          to="/"
          className="flex shrink-0 items-center gap-2"
          aria-label="LectureLoop beta, home"
        >
          <BrandMark className="h-5 w-7 shrink-0 text-white max-[22rem]:hidden" />
          <span className="text-xl font-bold tracking-tight" aria-hidden="true">
            LectureLoop
          </span>
          {/* Beta tag (the signed-in header has its own shared one). */}
          <span
            className="rounded-full bg-[#d6ff5c] px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none tracking-[0.08em] text-[#0d0d12]"
            data-testid="landing-beta-tag"
            aria-hidden="true"
          >
            Beta
          </span>
        </Link>
        <nav className="flex items-center gap-1 sm:gap-2" aria-label="Main">
          {[
            ["#features", "Features"],
            ["#how", "How it works"],
            ["#faq", "FAQ"],
          ].map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="hidden rounded-full px-3 py-2 text-sm font-medium text-white/70 hover:text-white focus-visible:outline-2 focus-visible:outline-white lg:inline-flex"
            >
              {label}
            </a>
          ))}
          <ThemeToggle className="h-8 w-8 text-white/85 hover:bg-white/10 hover:text-white focus-visible:outline-white sm:h-9 sm:w-9" />
          <Link
            to="/auth"
            className="whitespace-nowrap rounded-full px-2 py-2 text-sm font-semibold text-white/85 hover:text-white sm:px-4"
          >
            Sign in
          </Link>
          <Link
            to="/auth"
            className="hidden items-center whitespace-nowrap rounded-full px-5 py-2 text-sm font-semibold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 sm:inline-flex"
            style={{ backgroundColor: VIOLET, outlineColor: VIOLET }}
          >
            Get started
          </Link>
        </nav>
      </div>
    </header>
  );
}

/* -------------------------------------------------------------------- data */

type Feature = {
  id: string;
  title: string;
  body: string;
  visual: ReactNode;
  dark?: boolean;
  span: string;
};

const features: Feature[] = [
  {
    id: "setup",
    title: "Set up your semester in a minute",
    body: "Search NYU classes by school and program, or import your Albert class calendar (.ics) to add every class with its times at once.",
    visual: <SetupVisual />,
    span: "lg:col-span-3",
  },
  {
    id: "slides",
    title: "Notes right next to the slides",
    body: "Open the lecture's PDF or PowerPoint and type beside it, or write on the slides with Apple Pencil, with a highlighter and a laser pointer.",
    visual: <SlidesVisual />,
    dark: true,
    span: "lg:col-span-3",
  },
  {
    id: "summary",
    title: "AI summaries of your notes",
    body: "One click turns what you wrote into a clear, organised summary for revision. Export notes or summary to Word or PDF.",
    visual: <SummaryVisual />,
    span: "lg:col-span-2",
  },
  {
    id: "transcribe",
    title: "Record and transcribe lectures",
    body: "Live level bars show the mic is picking up the room. Save the audio and LectureLoop can improve the transcript from the recording.",
    visual: <TranscribeVisual />,
    span: "lg:col-span-2",
  },
  {
    id: "reminders",
    title: "Never miss a class",
    body: "A countdown to your next lecture, a flip-clock class timer, and reminders 15 and 5 minutes before each class.",
    visual: <RemindersVisual />,
    dark: true,
    span: "lg:col-span-2",
  },
  {
    id: "offline",
    title: "Works offline",
    body: "Notes, handwriting and slides you've opened save on your device and sync when you're back online.",
    visual: <OfflineVisual />,
    span: "lg:col-span-3",
  },
  {
    id: "private",
    title: "Private by default",
    body: "Your notes, handwriting, transcripts and summaries are only yours. Other students can't see them, and there's no shared class summary.",
    visual: <PrivateVisual />,
    dark: true,
    span: "lg:col-span-3",
  },
];

const steps = [
  {
    title: "Sign up with your NYU email",
    body: "Use your @nyu.edu or @stern.nyu.edu address and confirm it from your inbox.",
  },
  {
    title: "Add your classes",
    body: "Pick your school and search NYU classes, or import your Albert calendar. Choose your section to get class times.",
  },
  {
    title: "Take notes in class",
    body: "Type, handwrite on the slides or in a notebook, or record the lecture and get a transcript.",
  },
  {
    title: "Summarize and review",
    body: "Get an AI summary of your notes, then review or export everything, class by class.",
  },
];

const faqs: { q: string; a: ReactNode }[] = [
  {
    q: "Is LectureLoop free?",
    a: (
      <>
        Yes. The Free plan includes notes, handwriting, slides and transcription for every class,
        plus {FREE_SUMMARIES_PER_WEEK} AI note summaries a week (the count resets every Monday).
        Pro, at {PLANS.pro.price} a month, adds unlimited summaries (up to {PRO_SUMMARIES_PER_DAY} a
        day). Pro Plus, at {PLANS.pro_plus.price} a month, includes Pro and higher daily limits for
        some AI tools. See{" "}
        <Link
          to="/plans"
          className="font-semibold text-bold-violet-text underline-offset-4 hover:underline"
        >
          Plans
        </Link>
        .
      </>
    ),
  },
  {
    q: "Is it only for NYU students?",
    a: "For now, yes. You sign up with an @nyu.edu or @stern.nyu.edu email, and class search and Albert import use NYU's class listings.",
  },
  {
    q: "Does it work on iPad with Apple Pencil?",
    a: "Yes. LectureLoop runs in the browser on iPad, laptop and phone. On iPad you can write on the slides or in a notebook with Apple Pencil and turn your handwriting into text.",
  },
  {
    q: "Which slides can I use?",
    a: "Add the lecture slides as a PDF or a PowerPoint (.pptx) file. They stay with the class, next to your notes.",
  },
  {
    q: "What happens without internet?",
    a: "Your notes, handwriting and slides you've already opened are saved on your device, and changes sync when you're back online. AI features like summaries and handwriting-to-text need a connection.",
  },
  {
    q: "Who can see my notes?",
    a: (
      <>
        Only you. Notes, handwriting, transcripts and summaries are private to your account, and you
        can delete them at any time. Read the{" "}
        <Link
          to="/privacy"
          className="font-semibold text-bold-violet-text underline-offset-4 hover:underline"
        >
          privacy policy
        </Link>
        .
      </>
    ),
  },
];

/* --------------------------------------------------------------------- page */

export function LandingMain() {
  return (
    <main data-public-home className="flex-1 overflow-x-clip bg-bold-page text-bold-ink">
      <LandingVisualStyles />

      {/* Hero */}
      <section
        className={`${container} grid items-center gap-10 pb-16 pt-12 sm:pt-16 lg:grid-cols-2 lg:gap-12 lg:pb-24`}
        aria-labelledby="hero-title"
      >
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.1em] text-campus-ink">
            <GraduationCap className="h-5 w-5" aria-hidden="true" />
            For NYU students
          </p>
          <h1
            id="hero-title"
            className="mt-6 text-[2.75rem] font-bold leading-[1.1] tracking-[-0.02em] text-bold-ink sm:text-[3.5rem] xl:text-[4.25rem]"
            style={headingFont}
          >
            Every lecture,
            <span className="block font-medium italic text-campus-ink">
              in your{" "}
              <span className="relative inline-block">
                words.
                <svg
                  viewBox="0 0 160 14"
                  preserveAspectRatio="none"
                  className="absolute -bottom-[0.12em] left-0 h-[0.16em] w-full text-campus-line"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M1 9C40 3 100 0 159 3 110 3 60 6 1 11Z" />
                  <path d="M32 13C70 8 110 6 150 7 112 8 76 10 32 14Z" />
                </svg>
              </span>
            </span>
          </h1>
          <p className="mt-8 max-w-[30rem] text-lg leading-relaxed text-bold-text">
            Take notes right beside your slides, record class, and turn what you wrote into an AI
            summary for review.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link
              to="/auth"
              className="inline-flex items-center justify-center rounded-xl bg-campus-button px-7 py-4 text-sm font-semibold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-campus-button"
            >
              Get started free
            </Link>
            <a
              href="#tour"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-bold-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-campus-button"
            >
              <CirclePlay className="h-5 w-5 text-campus-ink" aria-hidden="true" />
              See a sample class
            </a>
          </div>
          <p className="mt-6 text-sm text-bold-muted">
            {FREE_SUMMARIES_PER_WEEK} free AI summaries a week · No credit card needed
          </p>
        </div>

        <CampusPicture className="mx-auto w-full max-w-[38rem] lg:max-w-none" />
      </section>

      {/* Product tour */}
      <section
        id="tour"
        className={`${container} scroll-mt-6 pb-20 lg:pb-28`}
        aria-labelledby="tour-title"
      >
        <div className="mb-8 flex flex-col gap-3 sm:mb-10 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <p className={eyebrow}>A look inside</p>
            <h2 id="tour-title" className={`${sectionTitle} mt-3`} style={headingFont}>
              One page for each class.
            </h2>
          </div>
          <p className="max-w-md text-base leading-relaxed text-bold-text">
            Slides on one side, your notes on the other, a class timer on top and your AI summary
            underneath. Here's what a class looks like.
          </p>
        </div>
        <ClassPagePreview />
      </section>

      {/* Features */}
      <section
        id="features"
        className={`${container} scroll-mt-6 pb-20 lg:pb-28`}
        aria-labelledby="features-title"
      >
        <p className={eyebrow}>Features</p>
        <h2 id="features-title" className={`${sectionTitle} mt-3 max-w-3xl`} style={headingFont}>
          Everything from class, in one place.
        </h2>
        <ul className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-6">
          {features.map((f, i) => (
            <li
              key={f.id}
              className={`flex flex-col justify-between gap-6 rounded-[1.5rem] p-6 sm:p-7 ${f.span} ${
                f.span === "lg:col-span-3"
                  ? "xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] xl:items-center xl:gap-8"
                  : ""
              } ${
                f.dark
                  ? "bg-bold-panel text-white dark:bg-[#221e33] dark:ring-1 dark:ring-white/10"
                  : "bg-bold-block"
              } ${i === features.length - 1 && features.length % 2 === 1 ? "md:col-span-2" : ""}`}
              data-testid={`landing-feature-${f.id}`}
            >
              <div>
                <span
                  className={`text-xs font-bold tabular-nums ${f.dark ? "text-[#d6ff5c]" : "text-bold-violet-text"}`}
                  style={headingFont}
                  aria-hidden="true"
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
                <h3
                  className={`mt-2 text-xl font-bold tracking-tight sm:text-[1.4rem] ${f.dark ? "text-white" : "text-bold-ink"}`}
                  style={headingFont}
                >
                  {f.title}
                </h3>
                <p
                  className={`mt-2 text-[0.95rem] leading-relaxed ${f.dark ? "text-white/75" : "text-bold-text"}`}
                >
                  {f.body}
                </p>
              </div>
              <div className="min-w-0">{f.visual}</div>
            </li>
          ))}
        </ul>
      </section>

      {/* How it works */}
      <section
        id="how"
        className={`${container} scroll-mt-6 pb-20 lg:pb-28`}
        aria-labelledby="how-title"
      >
        <div className="rounded-[1.75rem] bg-bold-block p-6 sm:p-10 xl:p-14">
          <p className={eyebrow}>How it works</p>
          <h2 id="how-title" className={`${sectionTitle} mt-3`} style={headingFont}>
            From sign-up to summary in four steps.
          </h2>
          <ol className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
            {steps.map((step, i) => (
              <li key={step.title} className="relative flex flex-col gap-3">
                <span className="flex items-center gap-3" aria-hidden="true">
                  <span
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-bold-ink text-sm font-bold text-bold-on-ink"
                    style={headingFont}
                  >
                    {i + 1}
                  </span>
                  {i < steps.length - 1 && (
                    <span className="hidden h-px flex-1 bg-bold-input-line lg:block" />
                  )}
                </span>
                <h3 className="text-lg font-bold tracking-tight text-bold-ink" style={headingFont}>
                  {step.title}
                </h3>
                <p className="text-[0.95rem] leading-relaxed text-bold-text">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* FAQ */}
      <section
        id="faq"
        className={`${container} scroll-mt-6 grid gap-8 pb-20 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16 lg:pb-28`}
        aria-labelledby="faq-title"
      >
        <div>
          <p className={eyebrow}>FAQ</p>
          <h2 id="faq-title" className={`${sectionTitle} mt-3`} style={headingFont}>
            Questions, answered.
          </h2>
          <p className="mt-4 max-w-sm text-base leading-relaxed text-bold-text">
            Something else?{" "}
            <Link
              to="/contact"
              className="font-semibold text-bold-violet-text underline-offset-4 hover:underline"
            >
              Get in touch
            </Link>
            .
          </p>
        </div>
        <div className="divide-y divide-bold-input-line rounded-[1.5rem] bg-bold-block px-5 sm:px-7">
          {faqs.map((f, i) => (
            <details key={f.q} className="group py-1" data-testid="landing-faq" open={i === 0}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-lg py-4 text-left text-base font-semibold text-bold-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6d4aff] sm:text-lg [&::-webkit-details-marker]:hidden">
                <h3 style={headingFont} className="font-bold tracking-tight">
                  {f.q}
                </h3>
                <ChevronDown
                  className="h-5 w-5 shrink-0 text-bold-muted transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </summary>
              <p className="pb-5 pr-8 text-[0.95rem] leading-relaxed text-bold-text">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* Final call to action */}
      <section className={`${container} pb-24`} aria-labelledby="cta-title">
        <div
          className="relative flex flex-col items-start justify-between gap-6 overflow-hidden rounded-[1.75rem] p-8 text-white sm:flex-row sm:items-center sm:p-12"
          style={{ backgroundColor: VIOLET }}
        >
          <span
            className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[#d6ff5c] opacity-20 blur-2xl"
            aria-hidden="true"
          />
          <div className="relative min-w-0">
            <h2
              id="cta-title"
              className="text-3xl font-bold tracking-[-0.015em] text-balance text-white sm:text-4xl"
              style={headingFont}
            >
              Your next lecture, sorted.
            </h2>
            <p className="mt-2 text-white/85">
              Free with {FREE_SUMMARIES_PER_WEEK} AI summaries a week. Sign in with your NYU email.
            </p>
          </div>
          <Link
            to="/auth"
            className={`${pill} relative shrink-0 bg-white text-[#0d0d12] hover:bg-[#ececea]`}
            style={{ outlineColor: "#fff" }}
          >
            Get started free <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </section>
    </main>
  );
}
