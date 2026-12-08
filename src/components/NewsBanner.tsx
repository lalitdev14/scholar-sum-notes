import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, ChevronLeft, ChevronRight, Newspaper, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { getTopicNews } from "@/lib/news.functions";
import {
  TOPIC_LABELS,
  newsHiddenKey,
  newsTopicKey,
  relativeAge,
  topicForClass,
  topicFromText,
  type NewsItem,
  type NewsTopic,
} from "@/lib/news-topics";
import { useOnline } from "@/lib/offline/engine";
import { cn } from "@/lib/utils";

/* ---------- per-device settings (localStorage, synced between components) ---------- */

const CHANGE_EVENT = "lectureloop:news-settings";

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* private mode / blocked storage: the setting just isn't remembered */
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribeSettings(cb: () => void) {
  window.addEventListener(CHANGE_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(CHANGE_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

function useStoredValue(key: string): string | null {
  return useSyncExternalStore(
    subscribeSettings,
    () => readStorage(key),
    () => null,
  );
}

/** Whether the news banner is hidden for a class on this device, and a setter. */
function useNewsHidden(classId: string): [boolean, (hidden: boolean) => void] {
  const hidden = useStoredValue(newsHiddenKey(classId)) === "1";
  const set = useCallback(
    (h: boolean) => writeStorage(newsHiddenKey(classId), h ? "1" : null),
    [classId],
  );
  return [hidden, set];
}

function parseStoredTopic(raw: string | null): NewsTopic | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<NewsTopic>;
    if (typeof v.label === "string" && typeof v.query === "string" && v.label && v.query) {
      return { label: v.label.slice(0, 60), query: v.query.slice(0, 120) };
    }
  } catch {
    /* ignore */
  }
  return null;
}

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      if (typeof window === "undefined" || !window.matchMedia) return () => {};
      const mq = window.matchMedia(query);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () =>
      typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : false,
    () => false,
  );
}

/* ---------- header button to show a hidden banner again ---------- */

/** "News" button for the class header; only shown while the banner is hidden. */
export function NewsBannerShowButton({ classId }: { classId: string }) {
  const [hidden, setHidden] = useNewsHidden(classId);
  if (!hidden) return null;
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => setHidden(false)}
      title="Show topic news"
      aria-label="Show topic news"
      data-testid="news-show"
    >
      <Newspaper className="h-4 w-4 sm:mr-2" />
      <span className="hidden sm:inline">News</span>
    </Button>
  );
}

/* ---------- the banner ---------- */

const PX_PER_SECOND = 50;

function Headline({
  item,
  now,
  tabbable = true,
}: {
  item: NewsItem;
  now: number;
  tabbable?: boolean;
}) {
  const age = relativeAge(item.publishedAt, now);
  const meta = [item.source, age].filter(Boolean).join(" · ");
  return (
    <a
      href={item.link}
      target="_blank"
      rel="noopener noreferrer"
      tabIndex={tabbable ? undefined : -1}
      className="group/link inline-flex min-w-0 items-baseline gap-2 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-testid={tabbable ? "news-headline" : undefined}
    >
      <span className="truncate font-medium text-foreground group-hover/link:underline">
        {item.title}
      </span>
      {meta && <span className="shrink-0 text-xs text-muted-foreground">{meta}</span>}
    </a>
  );
}

function Ticker({ items, now }: { items: NewsItem[]; now: number }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [duration, setDuration] = useState(60);
  useLayoutEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const measure = () => setDuration(Math.max(20, el.scrollWidth / 2 / PX_PER_SECOND));
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [items]);
  const copy = (tabbable: boolean) => (
    <ul
      className="flex shrink-0 items-center"
      aria-hidden={tabbable ? undefined : true}
      aria-label={tabbable ? "Headlines" : undefined}
    >
      {items.map((item) => (
        <li key={item.link} className="flex shrink-0 items-center whitespace-nowrap pr-8">
          <span aria-hidden className="mr-3 h-1 w-1 rounded-full bg-primary/70" />
          <Headline item={item} now={now} tabbable={tabbable} />
        </li>
      ))}
    </ul>
  );
  return (
    <div
      className="news-ticker relative min-w-0 flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_1.5rem,black_calc(100%-1.5rem),transparent)]"
      data-testid="news-ticker"
    >
      <div
        ref={trackRef}
        className="news-ticker-track flex w-max"
        style={{ ["--news-duration" as string]: `${duration}s` }}
        data-testid="news-ticker-track"
      >
        {copy(true)}
        {copy(false)}
      </div>
    </div>
  );
}

/**
 * One headline at a time with prev/next buttons and swipe. Renders two siblings (headline and
 * buttons) so the banner can lay them out in one row, or in two rows on phones.
 */
function SingleHeadline({
  items,
  now,
  stacked,
}: {
  items: NewsItem[];
  now: number;
  stacked: boolean;
}) {
  const [index, setIndex] = useState(0);
  const touchX = useRef<number | null>(null);
  const count = items.length;
  const i = count ? index % count : 0;
  const go = (d: number) => setIndex((v) => (((v + d) % count) + count) % count);
  const item = items[i];
  if (!item) return null;
  return (
    <>
      <div
        className={cn(
          "flex min-w-0 items-center",
          stacked ? "order-last basis-full px-1.5" : "flex-1",
        )}
        aria-live="polite"
        data-testid="news-single"
        onTouchStart={(e) => {
          touchX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          const start = touchX.current;
          const end = e.changedTouches[0]?.clientX;
          touchX.current = null;
          if (start === null || end === undefined) return;
          if (Math.abs(end - start) > 40) go(end < start ? 1 : -1);
        }}
      >
        <Headline item={item} now={now} />
      </div>
      {count > 1 && (
        <div className={cn("flex shrink-0 items-center", stacked && "ml-auto")}>
          <span className="mr-1 text-xs tabular-nums text-muted-foreground">
            {i + 1}/{count}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => go(-1)}
            aria-label="Previous headline"
            data-testid="news-prev"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => go(1)}
            aria-label="Next headline"
            data-testid="news-next"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}
    </>
  );
}

function TopicPicker({
  topic,
  isCustom,
  onChange,
}: {
  topic: NewsTopic;
  isCustom: boolean;
  onChange: (t: NewsTopic | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(topic.label);
  useEffect(() => {
    if (open) setText(topic.label);
  }, [open, topic.label]);
  const apply = (value: string) => {
    const t = topicFromText(value);
    if (!t) return;
    onChange(t);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex max-w-[11rem] shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`News topic: ${topic.label}. Change topic`}
          data-testid="news-topic"
        >
          <Newspaper className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Topic: {topic.label}</span>
          <ChevronDown className="h-3 w-3 shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            apply(text);
          }}
          className="space-y-2"
        >
          <label htmlFor="news-topic-input" className="text-xs font-medium text-muted-foreground">
            News topic for this class
          </label>
          <div className="flex gap-2">
            <Input
              id="news-topic-input"
              value={text}
              maxLength={60}
              onChange={(e) => setText(e.target.value)}
              placeholder="e.g. Finance, climate, biotech"
              className="h-8"
              data-testid="news-topic-input"
            />
            <Button type="submit" size="sm" className="h-8" disabled={!text.trim()}>
              Save
            </Button>
          </div>
        </form>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {TOPIC_LABELS.slice(0, 8).map((label) => (
            <button
              key={label}
              type="button"
              onClick={() => apply(label)}
              className={cn(
                "rounded-full border px-2 py-0.5 text-xs hover:bg-accent",
                label === topic.label && "border-primary text-primary",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {isCustom && (
          <Button
            variant="ghost"
            size="sm"
            className="mt-2 h-7 px-2 text-xs"
            onClick={() => {
              onChange(null);
              setOpen(false);
            }}
            data-testid="news-topic-reset"
          >
            <RotateCcw className="mr-1.5 h-3 w-3" />
            Use the class's topic
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Slim banner of recent headlines for the class topic (Finance → markets news), under the
 * class header. Fixed height; hides itself when offline, when hidden for this class, or when
 * there's no news (feed down, timeout, nothing recent).
 */
export function NewsBanner({
  classId,
  subject,
  code,
  className,
}: {
  classId: string;
  subject: string | null | undefined;
  code: string | null | undefined;
  className?: string;
}) {
  const online = useOnline();
  const [hidden, setHidden] = useNewsHidden(classId);
  const stored = parseStoredTopic(useStoredValue(newsTopicKey(classId)));
  const topic = stored ?? topicForClass(subject, code);
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const phone = useMediaQuery("(max-width: 639px)");
  const fetchNews = useServerFn(getTopicNews);
  const enabled = online && !hidden;
  const news = useQuery({
    queryKey: ["topic-news", topic.query.toLowerCase()],
    enabled,
    staleTime: 30 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const res = await fetchNews({ data: { query: topic.query } });
      return Array.isArray(res?.items) ? res.items : [];
    },
  });
  // Refresh relative ages every minute.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  if (!enabled || news.isError) return null;
  const items = news.data ?? [];
  if (!news.isPending && !items.length) return null;

  return (
    <section
      aria-label={`${topic.label} news`}
      className={cn(
        "flex overflow-hidden rounded-lg border bg-card/70 px-2 text-sm shadow-xs",
        // Fixed height so the notes and slides below never move: one row, or two on phones.
        phone
          ? "h-[4.25rem] flex-wrap content-center items-center gap-x-1 gap-y-0.5"
          : "h-10 items-center gap-2",
        className,
      )}
      data-testid="news-banner"
    >
      <TopicPicker
        topic={topic}
        isCustom={!!stored}
        onChange={(t) => writeStorage(newsTopicKey(classId), t ? JSON.stringify(t) : null)}
      />
      {!phone && <span aria-hidden className="h-4 w-px shrink-0 bg-border" />}
      {news.isPending ? (
        <span
          className={cn(
            "flex-1 truncate text-xs text-muted-foreground",
            phone && "order-last basis-full px-1.5",
          )}
          data-testid="news-loading"
        >
          Loading {topic.label.toLowerCase()} news…
        </span>
      ) : reduceMotion || phone ? (
        <SingleHeadline key={topic.query} items={items} now={now} stacked={phone} />
      ) : (
        <Ticker items={items} now={now} />
      )}
      <Button
        variant="ghost"
        size="icon"
        className={cn("h-7 w-7 shrink-0", phone && items.length < 2 && "ml-auto")}
        onClick={() => setHidden(true)}
        aria-label="Hide news for this class"
        title="Hide news for this class (show it again from the News button in the header)"
        data-testid="news-hide"
      >
        <X className="h-4 w-4" />
      </Button>
    </section>
  );
}
