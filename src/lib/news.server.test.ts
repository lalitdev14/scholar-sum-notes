import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  NEWS_CACHE_MS,
  NEWS_TIMEOUT_MS,
  NewsUnavailableError,
  clearNewsCache,
  decodeEntities,
  getNews,
  newsSearchUrl,
  parseRss,
  safeLink,
  setNewsHttpFetch,
  textContent,
} from "./news.server";

const FIXTURE = readFileSync(join(import.meta.dir, "__fixtures__/google-news-finance.xml"), "utf8");
const NOW = Date.parse("2026-12-06T17:30:00Z");

afterEach(() => {
  setNewsHttpFetch(null);
  clearNewsCache();
  delete process.env["NEWS_RSS_BASE_URL"];
});

describe("parseRss (Google News fixture)", () => {
  const items = parseRss(FIXTURE, NOW);

  test("keeps only valid items from the last 3 days, newest first, at most 10", () => {
    expect(items.map((i) => i.source)).toEqual([
      "Bloomberg",
      "Reuters",
      "CoinDesk",
      "CNBC",
      "Financial Times",
      "The Wall Street Journal",
    ]);
    expect(items.length).toBeLessThanOrEqual(10);
    for (let k = 1; k < items.length; k++) {
      expect(Date.parse(items[k - 1]!.publishedAt)).toBeGreaterThanOrEqual(
        Date.parse(items[k]!.publishedAt),
      );
    }
  });

  test("cuts the ' - Source' suffix and decodes CDATA and entities as text", () => {
    expect(items[0]!.title).toBe("Treasury yields & the dollar: what traders watch next");
    expect(items[1]).toEqual({
      title: "Stocks rally as Fed signals pause in rate hikes",
      link: "https://news.google.com/rss/articles/CBMiAAA1?oc=5",
      source: "Reuters",
      publishedAt: "2026-12-06T15:30:00.000Z",
    });
    expect(items[3]!.title).toBe('S&P 500 hits record; Nasdaq ’s tech surge — "AI trade" returns');
  });

  test("no markup or script survives in any field", () => {
    const ft = items.find((i) => i.source === "Financial Times")!;
    expect(ft.title).toBe("Oil prices slip on supply worries");
    for (const i of items) {
      expect(i.title).not.toMatch(/[<>]/);
      expect(i.source).not.toMatch(/[<>]/);
      expect(i.link.startsWith("https://")).toBe(true);
    }
  });

  test("drops javascript: links, missing/bad dates, empty titles, duplicates, old and future items", () => {
    const titles = items.map((i) => i.title).join("|");
    expect(titles).not.toContain("Malicious");
    expect(titles).not.toContain("No date");
    expect(titles).not.toContain("Bad date");
    expect(titles).not.toContain("Old news");
    expect(titles).not.toContain("Far-future");
    expect(titles).not.toContain("Unclosed");
    expect(items.filter((i) => i.title.startsWith("Stocks rally"))).toHaveLength(1);
  });

  test("caps at 10 items", () => {
    const many = Array.from(
      { length: 25 },
      (_, n) =>
        `<item><title>Headline ${n}</title><link>https://example.com/${n}</link><pubDate>${new Date(NOW - n * 60000).toUTCString()}</pubDate></item>`,
    ).join("");
    const out = parseRss(`<rss><channel>${many}</channel></rss>`, NOW);
    expect(out).toHaveLength(10);
    expect(out[0]!.title).toBe("Headline 0");
  });

  test("malformed or non-RSS input gives an empty list", () => {
    expect(parseRss("", NOW)).toEqual([]);
    expect(parseRss("<html><body>Oops</body></html>", NOW)).toEqual([]);
    expect(parseRss("<rss><channel><item><title>x", NOW)).toEqual([]);
    expect(parseRss("not xml at all & < >", NOW)).toEqual([]);
    expect(parseRss(undefined as unknown as string, NOW)).toEqual([]);
  });
});

describe("text helpers", () => {
  test("decodeEntities", () => {
    expect(decodeEntities("a &amp; b &lt;c&gt; &#39;d&#x27; &bogus; &#0;")).toBe(
      "a & b <c> 'd' &bogus; ",
    );
  });
  test("textContent strips tags and encoded tags", () => {
    expect(textContent("<![CDATA[<img src=x onerror=alert(1)>Hi]]>")).toBe("Hi");
    expect(textContent("&lt;a href=&quot;x&quot;&gt;Link&lt;/a&gt; text")).toBe("Link text");
  });
  test("safeLink allows only http(s)", () => {
    expect(safeLink("https://a.example/x?y=1&amp;z=2")).toBe("https://a.example/x?y=1&z=2");
    expect(safeLink("javascript:alert(1)")).toBe("");
    expect(safeLink("data:text/html,hi")).toBe("");
    expect(safeLink("/relative")).toBe("");
  });
});

describe("getNews", () => {
  const ok = () =>
    new Response(FIXTURE, { status: 200, headers: { "Content-Type": "application/rss+xml" } });

  test("builds the Google News search URL, overridable with NEWS_RSS_BASE_URL", () => {
    expect(newsSearchUrl("stock market OR finance")).toBe(
      "https://news.google.com/rss/search?q=stock%20market%20OR%20finance&hl=en-US&gl=US&ceid=US:en",
    );
    process.env["NEWS_RSS_BASE_URL"] = "http://localhost:9999/rss";
    expect(newsSearchUrl("ai")).toBe("http://localhost:9999/rss?q=ai&hl=en-US&gl=US&ceid=US:en");
  });

  test("caches per query for 30 minutes and shares concurrent fetches", async () => {
    const urls: string[] = [];
    setNewsHttpFetch(async (url) => {
      urls.push(url);
      return ok();
    });
    const [a, b] = await Promise.all([getNews("finance", NOW), getNews("Finance ", NOW)]);
    expect(a).toHaveLength(6);
    expect(b).toBe(a);
    expect(urls).toHaveLength(1);
    await getNews("finance", NOW + NEWS_CACHE_MS - 1000);
    expect(urls).toHaveLength(1);
    await getNews("technology", NOW);
    expect(urls).toHaveLength(2);
    await getNews("finance", NOW + NEWS_CACHE_MS + 1000);
    expect(urls).toHaveLength(3);
  });

  test("HTTP errors and non-RSS bodies throw NewsUnavailableError and aren't cached", async () => {
    let calls = 0;
    setNewsHttpFetch(async () => {
      calls++;
      return calls === 1
        ? new Response("busy", { status: 503 })
        : new Response("<html>captcha</html>");
    });
    await expect(getNews("finance", NOW)).rejects.toBeInstanceOf(NewsUnavailableError);
    await expect(getNews("finance", NOW)).rejects.toBeInstanceOf(NewsUnavailableError);
    expect(calls).toBe(2);
  });

  test("aborts after the 5 s timeout", async () => {
    expect(NEWS_TIMEOUT_MS).toBe(5000);
    let signal: AbortSignal | undefined;
    setNewsHttpFetch(
      (_url, init) =>
        new Promise((_, reject) => {
          signal = init.signal ?? undefined;
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const realSetTimeout = globalThis.setTimeout;
    // Run the timeout immediately so the test doesn't wait 5 s.
    globalThis.setTimeout = ((fn: () => void, ms: number) => {
      expect(ms).toBe(5000);
      return realSetTimeout(fn, 0);
    }) as typeof setTimeout;
    try {
      await expect(getNews("slow", NOW)).rejects.toBeInstanceOf(NewsUnavailableError);
    } finally {
      globalThis.setTimeout = realSetTimeout;
    }
    expect(signal?.aborted).toBe(true);
  });

  test("network errors become NewsUnavailableError", async () => {
    setNewsHttpFetch(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(getNews("finance", NOW)).rejects.toBeInstanceOf(NewsUnavailableError);
  });
});
