/**
 * Topic news for the class page banner: Google News RSS search, fetched and parsed on the
 * server (no API key, no CORS), cached in memory per query. Only plain-text titles, source
 * names, dates and http(s) links leave this module. Server-only: import it dynamically from
 * server function handlers.
 */

import type { NewsItem } from "@/lib/news-topics";

/** Base URL of the RSS search; override with NEWS_RSS_BASE_URL (e.g. a local mock). */
export function newsRssBase(): string {
  return process.env["NEWS_RSS_BASE_URL"]?.trim() || "https://news.google.com/rss/search";
}

/** The search URL for a query (US English edition). */
export function newsSearchUrl(query: string): string {
  const base = newsRssBase();
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
}

export const NEWS_TIMEOUT_MS = 5000;
export const NEWS_CACHE_MS = 30 * 60 * 1000;
export const NEWS_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
export const NEWS_MAX_ITEMS = 10;
/** Largest feed read (bytes); Google's feeds are ~100 KB. */
const MAX_FEED_CHARS = 2_000_000;
const MAX_CACHE_ENTRIES = 200;

/** The HTTP call, kept separate so tests can swap it out. */
export type HttpFetch = (url: string, init: RequestInit) => Promise<Response>;
let httpFetch: HttpFetch = (url, init) => fetch(url, init);
export function setNewsHttpFetch(fn: HttpFetch | null) {
  httpFetch = fn ?? ((url, init) => fetch(url, init));
}

/** Thrown when the feed is down, slow or unreadable. */
export class NewsUnavailableError extends Error {
  constructor(cause?: unknown) {
    super("News isn't available right now.");
    this.name = "NewsUnavailableError";
    if (cause !== undefined) (this as { cause?: unknown }).cause = cause;
  }
}

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
};

/** Decodes XML/HTML character references (&amp;, &#39;, &#x2019;); unknown ones are kept. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, ref: string) => {
    if (ref[0] === "#") {
      const n =
        ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      if (!Number.isFinite(n) || n <= 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return "";
      return String.fromCodePoint(n);
    }
    return NAMED[ref.toLowerCase()] ?? all;
  });
}

/**
 * The text of an element's content: CDATA unwrapped, entities decoded, any markup removed
 * (so nothing HTML-like survives), whitespace collapsed.
 */
export function textContent(raw: string): string {
  let s = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, c: string) =>
    // CDATA content is literal: escape it so the tag strip below treats it as text, not markup.
    c.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
  );
  s = s.replace(/<[^>]*>/g, " "); // real child tags
  s = decodeEntities(s);
  // Entity-encoded markup (e.g. "&lt;b&gt;") decodes to tags: drop script/style blocks with
  // their content, then strip the remaining tags.
  s = s.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
  s = s.replace(/<\/?[a-z][^>]*>/gi, " ");
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  return s.replace(/\s+/g, " ").trim();
}

/** The content of the first `<tag …>…</tag>` in `xml`, or null. */
function element(xml: string, tag: string): { content: string } | null {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}\\s*>`, "i");
  const m = re.exec(xml);
  return m ? { content: m[1] ?? "" } : null;
}

/** An absolute http(s) URL, or "" for anything else (javascript:, data:, relative, junk). */
export function safeLink(raw: string): string {
  const s = textContent(raw);
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.toString();
  } catch {
    return "";
  }
}

/**
 * Parses an RSS feed into recent headlines: items with a title, an http(s) link and a date
 * no more than three days old (and not more than an hour in the future), newest first,
 * duplicates dropped, at most 10. Malformed items are skipped; a feed that isn't RSS gives [].
 * Google News titles end in " - Source", which is cut when it repeats the source.
 */
export function parseRss(xml: string, now: number = Date.now()): NewsItem[] {
  if (typeof xml !== "string" || !xml) return [];
  const body = xml.length > MAX_FEED_CHARS ? xml.slice(0, MAX_FEED_CHARS) : xml;
  const items: (NewsItem & { t: number })[] = [];
  const seen = new Set<string>();
  const itemRe = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item\s*>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(body))) {
    const inner = m[1] ?? "";
    const titleEl = element(inner, "title");
    const linkEl = element(inner, "link");
    const dateEl = element(inner, "pubDate") ?? element(inner, "dc:date");
    if (!titleEl || !linkEl || !dateEl) continue;
    let title = textContent(titleEl.content);
    const link = safeLink(linkEl.content);
    const t = Date.parse(textContent(dateEl.content));
    if (!title || !link || !Number.isFinite(t)) continue;
    if (now - t > NEWS_MAX_AGE_MS || t - now > 60 * 60 * 1000) continue;
    const sourceEl = element(inner, "source");
    let source = sourceEl ? textContent(sourceEl.content) : "";
    if (!source) {
      // No <source>: Google's " - Publisher" suffix is the best we have.
      const dash = title.lastIndexOf(" - ");
      if (dash > 0 && title.length - dash <= 60) source = title.slice(dash + 3).trim();
    }
    if (source && title.endsWith(` - ${source}`) && title.length > source.length + 3) {
      title = title.slice(0, -(source.length + 3)).trim();
    }
    title = title.slice(0, 300);
    source = source.slice(0, 80);
    const dedupe = title.toLowerCase();
    if (seen.has(dedupe) || seen.has(link)) continue;
    seen.add(dedupe);
    seen.add(link);
    items.push({ title, link, source, publishedAt: new Date(t).toISOString(), t });
  }
  items.sort((a, b) => b.t - a.t);
  return items.slice(0, NEWS_MAX_ITEMS).map(({ t: _t, ...item }) => item);
}

type CacheEntry = { at: number; items: NewsItem[] };
const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<NewsItem[]>>();

/** Empties the in-memory cache (tests). */
export function clearNewsCache() {
  cache.clear();
  inflight.clear();
}

/** Fetches and parses the feed, with a 5 s timeout. Throws NewsUnavailableError. */
async function fetchFeed(query: string, now: number): Promise<NewsItem[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NEWS_TIMEOUT_MS);
  try {
    const res = await httpFetch(newsSearchUrl(query), {
      headers: {
        Accept: "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8",
        "User-Agent": "Mozilla/5.0 (compatible; LectureLoop news banner)",
      },
      signal: controller.signal,
      redirect: "follow",
    });
    if (!res.ok) throw new NewsUnavailableError(`HTTP ${res.status}`);
    const xml = await res.text();
    if (!/<rss[\s>]|<channel[\s>]/i.test(xml)) throw new NewsUnavailableError("not RSS");
    return parseRss(xml, now);
  } catch (err) {
    if (err instanceof NewsUnavailableError) throw err;
    throw new NewsUnavailableError(err);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Recent headlines for a query, served from the in-memory cache for 30 minutes. Concurrent
 * requests for the same query share one fetch. Failures aren't cached.
 */
export async function getNews(query: string, now: number = Date.now()): Promise<NewsItem[]> {
  const key = query.trim().toLowerCase();
  const hit = cache.get(key);
  if (hit && now - hit.at < NEWS_CACHE_MS) return hit.items;
  const running = inflight.get(key);
  if (running) return running;
  const p = fetchFeed(query.trim(), now)
    .then((items) => {
      if (cache.size >= MAX_CACHE_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.delete(key);
      cache.set(key, { at: now, items });
      return items;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
