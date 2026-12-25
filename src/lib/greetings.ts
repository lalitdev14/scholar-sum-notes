import type { ClassPhase } from "@/lib/academic-calendar";
import { formatLectureTime, type LectureToday } from "@/lib/next-lecture";

/** The welcome on the signed-in home page: "<greeting>, <first name>.", by the student's clock. */
export function homeGreeting(hour: number): string {
  const part = partOfDay(hour);
  return part === "morning"
    ? "Good morning"
    : part === "afternoon"
      ? "Good afternoon"
      : "Good evening";
}

type PartOfDay = "morning" | "afternoon" | "evening";
const partOfDay = (hour: number): PartOfDay =>
  hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 17 ? "afternoon" : "evening";

/** `id` names the line without its changing parts, so the same one isn't shown twice in a row. */
export type GreetingLine = { id: string; text: string };

export type GreetingClass = {
  id: string;
  subject: string;
  /** Where the class is in its semester, by the university calendar. */
  phase: ClassPhase;
  /** "YYYY-MM-DD" of its first day, when known. */
  first: string | null;
  /** It has saved class times. */
  scheduled: boolean;
};

export type GreetingFacts = {
  now: Date;
  /** The hour on the student's clock. */
  hour: number;
  classes: GreetingClass[];
  /** Today's lectures, in order; the ones that have ended too. */
  today: LectureToday[];
  /** The university's name for today when no class meets ("Fall Break - No classes scheduled"). */
  dayOff: string | null;
  /** The next term in the calendar and its first day. */
  nextTerm: { term: string; start: string } | null;
};

/** "2027-01-19" → "Tuesday, January 19". */
const longDate = (iso: string) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date(`${iso}T00:00:00Z`));

/**
 * What can be said now: about today, and about the student's courses. Only classes that are on
 * (or have their finals, or are about to start) are named, never finished ones.
 */
export function greetingLines(f: GreetingFacts): { today: GreetingLine[]; course: GreetingLine[] } {
  const part = partOfDay(f.hour);
  const general = (id: string, texts: string[]) =>
    texts.map((text, i) => ({ id: `${id}-${i}`, text }));

  if (!f.classes.length)
    return {
      today: [],
      course: general(
        `general-${part}`,
        {
          morning: ["A fresh page is ready when you are.", "What are you learning today?"],
          afternoon: ["How's the day going so far?", "Room for one more page of notes?"],
          evening: ["What did you learn today?", "A quiet hour is good for tidying up notes."],
        }[part],
      ),
    };

  const course = f.classes.flatMap(({ id, subject: s, phase, first }) => {
    const lines = {
      over: [],
      upcoming: first ? [`${s} starts on ${longDate(first)}.`] : [],
      finals: [`Finals are on. Time to go over ${s}?`, `One last look at your ${s} notes?`],
      running: {
        morning: [
          `Start the day with a look at ${s}?`,
          `${s}: what do you want to understand today?`,
        ],
        afternoon: [
          `A good time to tidy up your ${s} notes.`,
          `What's still unclear in ${s}? Write it down.`,
        ],
        evening: [
          `A short look at ${s} before the day ends?`,
          `Could you explain one idea from ${s} to a friend?`,
        ],
      }[part],
    }[phase];
    return general(`course-${phase}-${part}-${id}`, lines);
  });
  if (f.classes.some((c) => c.phase === "running" || c.phase === "finals"))
    return { today: todayLines(f), course };

  // Between semesters.
  return {
    today: [],
    course: [
      ...course,
      ...general("break", [
        "Your classes are done for the semester. Enjoy the break.",
        "All your notes are here whenever you need them.",
        ...(f.nextTerm ? [`${f.nextTerm.term} starts on ${longDate(f.nextTerm.start)}.`] : []),
      ]),
    ],
  };
}

function todayLines({ now, today, classes, dayOff }: GreetingFacts): GreetingLine[] {
  const at = (d: Date) => formatLectureTime(d, now).replace(/^\w+ /, "");
  const current = today.find((l) => l.start <= now && now < l.end);
  if (current)
    return [
      { id: "now-0", text: `${current.item.name} is on now, until ${at(current.end)}.` },
      { id: "now-1", text: `You're in ${current.item.name} until ${at(current.end)}.` },
    ];
  const left = today.filter((l) => l.start > now);
  const next = left[0];
  if (next) {
    const { name } = next.item;
    return [
      { id: "next-0", text: `${name} is at ${at(next.start)} today.` },
      left.length > 1
        ? {
            id: "next-many",
            text: `${left.length} classes ahead today, starting with ${name} at ${at(next.start)}.`,
          }
        : { id: "next-1", text: `Ready for ${name} at ${at(next.start)}?` },
    ];
  }
  const last = today.at(-1);
  if (last)
    return [
      { id: "done-0", text: `${last.item.name} is done for today. Sum it up while it's fresh.` },
      { id: "done-1", text: `How was ${last.item.name} today?` },
    ];
  const running = classes.filter((c) => c.phase === "running");
  if (!running.length) return [];
  // "Fall Break - No classes scheduled" → "Fall Break"
  if (dayOff)
    return [{ id: "day-off", text: `No classes today: ${dayOff.replace(/\s+[-–—(].*$/, "")}.` }];
  // Only when every class has times is it known that none meets.
  if (!running.every((c) => c.scheduled)) return [];
  return running.map((c) => ({
    id: `free-${c.id}`,
    text: `No classes today. Time to catch up on ${c.subject}?`,
  }));
}

/**
 * Picks a line: today's classes half of the time (when there is something to say), the courses
 * otherwise. `random` is two numbers from 0 up to 1 drawn once per visit, so the line stays put.
 */
export function pickLine(
  lines: ReturnType<typeof greetingLines>,
  random: readonly [number, number],
  lastId: string | null,
): GreetingLine | null {
  const fresh = (l: GreetingLine[]) => l.filter((x) => x.id !== lastId);
  const today = fresh(lines.today);
  const course = fresh(lines.course);
  const pool =
    today.length && (random[0] < 0.5 || !course.length)
      ? today
      : course.length
        ? course
        : [...lines.today, ...lines.course];
  return pool[Math.floor(random[1] * pool.length)] ?? null;
}
