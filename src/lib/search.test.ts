import { describe, expect, test } from "bun:test";
import {
  GROUP_CAP,
  MAX_QUERY,
  cleanText,
  findRanges,
  groupResults,
  isSearchable,
  likePattern,
  makeExcerpt,
  markAll,
  matchClass,
  matchHandwriting,
  matchNote,
  matchSummary,
  matchTranscript,
  normalizeQuery,
  quoteFilterValue,
  searchFilter,
  visiblePlainText,
  visibleText,
  type Marked,
  type SearchResult,
} from "./search";
import { parseClassTab } from "./class-tab";

const BIO = { id: "c1", subject: "Biology", code: "BIO-1", professor: "Prof. Cell", term: "Fall" };
const classes = new Map([["c1", BIO]]);
const marked = (m: Marked | null) => m?.ranges.map(([s, e]) => m.text.slice(s, e)) ?? [];

/** The part of Postgres ILIKE and PostgREST that matters: * is %, backslash escapes. */
function ilike(value: string, pattern: string) {
  let re = "";
  const chars = [...pattern.replaceAll("*", "%")];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    if (ch === "%") re += "[\\s\\S]*";
    else if (ch === "_") re += "[\\s\\S]";
    else re += (ch === "\\" ? chars[++i]! : ch).replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "iu").test(value);
}

describe("query", () => {
  test("trims, joins spaces, composes accents and caps the length", () => {
    expect(normalizeQuery("  krebs \n  cycle ")).toBe("krebs cycle");
    expect(normalizeQuery("cafe\u0301")).toBe("café");
    expect([...normalizeQuery("🧬".repeat(300))].length).toBe(MAX_QUERY);
  });
  test("needs two characters, counting an emoji once", () => {
    expect(isSearchable("a")).toBe(false);
    expect(isSearchable("🧬")).toBe(false);
    expect(isSearchable("ab")).toBe(true);
    expect(isSearchable("細胞")).toBe(true);
  });
});

describe("escaping", () => {
  test("LIKE wildcards are plain text", () => {
    expect(likePattern("100%")).toBe("%100\\%%");
    expect(likePattern("a_b")).toBe("%a\\_b%");
    expect(likePattern("a\\b")).toBe("%a\\\\b%");
    expect(ilike("100% sure", likePattern("100%"))).toBe(true);
    expect(ilike("1000 sure", likePattern("100%"))).toBe(false);
    expect(ilike("axb", likePattern("a_b"))).toBe(false);
    expect(ilike("C:\\temp", likePattern("c:\\t"))).toBe(true);
  });
  test("PostgREST's * never becomes a match-anything wildcard", () => {
    expect(likePattern("a*b")).toBe("%a_b%");
    expect(ilike("a then b", likePattern("a*b"))).toBe(false);
  });
  test("filter syntax stays inside the quoted value", () => {
    expect(quoteFilterValue('a"b\\c')).toBe('"a\\"b\\\\c"');
    const f = searchFilter(["title"], "x),user_id.neq.(y");
    expect(f).toBe('title.ilike."%x),user\\\\_id.neq.(y%"');
    expect(searchFilter(["title", "transcript"], "ab")).toBe(
      'title.ilike."%ab%",transcript.ilike."%ab%"',
    );
  });
  test("accents are looked up in both stored forms", () => {
    expect(searchFilter(["t"], "é1")).toBe('t.ilike."%é1%",t.ilike."%e\u03011%"');
  });
  test("the database filter never misses a visible match", () => {
    const stored = [
      ["<p>mito<strong>chon</strong>dria</p>", "mitochondria"],
      ["<p>fish &amp; chips</p>", "fish & chips"],
      ["<p>if a &lt; b then</p>", "a < b"],
      ["<p>one</p><p>two</p>", "one two"],
      ["<p>say &quot;hi&quot; now</p>", 'say "hi"'],
      ["<p>it’s 100%_\\ (a,b)</p>", "it's 100%_\\ (a,b)"],
      ["**Krebs** cycle", "krebs cycle"],
      ["<p>a*b</p>", "a*b"],
    ] as const;
    for (const [content, q] of stored) {
      expect(findRanges(visibleText(content), q).length).toBe(1);
      expect(ilike(content, likePattern(q, true))).toBe(true);
    }
  });
});

describe("visible text", () => {
  test("drops markup, keeps words apart across blocks", () => {
    expect(
      visibleText("<h2>Cells</h2><ul><li><p>one</p></li><li><p>two<br>three</p></li></ul>"),
    ).toBe("Cells one two three");
    expect(visibleText('<p><a href="https://strong.test" title="a > b">link</a></p>')).toBe("link");
    expect(visibleText("## Heading\n- **bold** [color=red]red[/color]")).toBe("Heading bold red");
    expect(visibleText("<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>")).toBe(
      "<script>alert(1)</script>",
    );
    expect(visibleText("")).toBe("");
  });
  test("markup words are not results", () => {
    const n = { id: "n", class_id: "c1", content: '<p><strong style="color: red">x</strong></p>' };
    for (const q of ["strong", "color", "<p>", "style"])
      expect(matchNote(n, classes, q)).toBeNull();
  });
  test("transcript heading marks are dropped, other # kept", () => {
    expect(visiblePlainText("## Topic\nuse C# here")).toBe("Topic use C# here");
  });
});

describe("matches and highlights", () => {
  test("ignores case, keeps offsets right when letters change length", () => {
    expect(findRanges("Krebs KREBS krebs", "krebs")).toEqual([
      [0, 5],
      [6, 11],
      [12, 17],
    ]);
    expect(marked(markAll("İstanbul ve İzmir", "izmir"))).toEqual(["İzmir"]);
    expect(marked(markAll("ΟΔΟΣ", "οδος"))).toEqual(["ΟΔΟΣ"]);
    expect(marked(markAll("Don’t “quote”", `don't "q`))).toEqual(["Don’t “q"]);
  });
  test("accents, other scripts and emoji", () => {
    expect(marked(markAll(cleanText("Un cafe\u0301 noir"), "CAFÉ"))).toEqual(["café"]);
    expect(findRanges("café", "cafe")).toEqual([]);
    expect(marked(markAll("Привет, Мир", "мир"))).toEqual(["Мир"]);
    expect(marked(markAll("植物細胞の構造", "細胞"))).toEqual(["細胞"]);
    expect(marked(markAll("علم الأحياء", "الأحياء"))).toEqual(["الأحياء"]);
    expect(marked(markAll("DNA 🧬 rocks", "🧬 r"))).toEqual(["🧬 r"]);
    // Never half of a joined emoji.
    expect(marked(markAll("hi 👩‍💻 there", "hi 👩"))).toEqual(["hi 👩‍💻"]);
  });
  test("excerpt is short, starts on a word and marks the match", () => {
    const text = `${"lorem ipsum ".repeat(500)}the Krebs cycle ${"dolor sit ".repeat(500)}`;
    const m = makeExcerpt(text, "krebs cycle")!;
    expect(m.text.length).toBeLessThan(230);
    expect(m.text).toMatch(/^…(lorem|ipsum) .*(dolor|sit)…$/);
    expect(marked(m)).toEqual(["Krebs cycle"]);
  });
  test("excerpt at the start and end of a text has no needless dots", () => {
    expect(makeExcerpt("Krebs cycle", "krebs")).toEqual({ text: "Krebs cycle", ranges: [[0, 5]] });
    expect(makeExcerpt("Krebs", "zzz")).toBeNull();
  });
  test("excerpt keeps whole characters in text without spaces", () => {
    for (const unit of ["👩‍💻", "細", "e\u0327"]) {
      for (let pad = 40; pad < 75; pad++) {
        const m = makeExcerpt(`${unit.repeat(pad)}XY${unit.repeat(200)}`, "xy")!;
        expect(marked(m)).toEqual(["XY"]);
        expect(m.text.replaceAll(unit, "").replaceAll("…", "")).toBe("XY");
      }
    }
  });
  test("a match longer than the lead still ends up in the excerpt", () => {
    const q = "x".repeat(MAX_QUERY);
    expect(marked(makeExcerpt(`${"a ".repeat(300)}${q}${" b".repeat(300)}`, q))).toEqual([q]);
  });
});

describe("results", () => {
  test("classes match on subject, code, professor and term", () => {
    expect(marked(matchClass(BIO, "biol")!.title)).toEqual(["Biol"]);
    expect(marked(matchClass(BIO, "cell")!.excerpt)).toEqual(["Cell"]);
    expect(matchClass(BIO, "1 · prof")).toBeNull();
    expect(matchClass({ id: "x", subject: "Art" }, "art")!.excerpt).toBeNull();
  });
  test("summaries include key takeaways, but only when there is a summary", () => {
    const row = {
      id: "n",
      class_id: "c1",
      summary: "**ATP** is made",
      key_points: ["Uses oxygen"],
    };
    expect(marked(matchSummary(row, classes, "atp is")!.excerpt)).toEqual(["ATP is"]);
    expect(marked(matchSummary(row, classes, "oxygen")!.excerpt)).toEqual(["oxygen"]);
    expect(matchSummary({ ...row, summary: " " }, classes, "oxygen")).toBeNull();
  });
  test("handwriting needs a match in the converted text; transcripts also match by title", () => {
    const page = { id: "p", class_id: "c1", notebook_title: "Lab book", transcript: "osmosis" };
    expect(matchHandwriting(page, classes, "osmosis")!.className).toBe("BIO-1 · Biology");
    expect(matchHandwriting(page, classes, "lab book")).toBeNull();
    const t = { id: "t", class_id: "c1", title: "Week 3", transcript: "hello" };
    expect(matchTranscript(t, classes, "week 3")!.excerpt).toBeNull();
    expect(matchTranscript({ ...t, class_id: "other" }, classes, "hello")).toBeNull();
  });
  test("groups keep their order, are capped and say when there is more", () => {
    const r = (kind: SearchResult["kind"], id: number): SearchResult => ({
      kind,
      id: String(id),
      classId: "c1",
      className: "x",
      title: null,
      excerpt: null,
    });
    const groups = groupResults([
      r("transcript", 0),
      ...Array.from({ length: GROUP_CAP + 2 }, (_, i) => r("note", i)),
      r("class", 0),
    ]);
    expect(groups.map((g) => [g.kind, g.results.length, g.more])).toEqual([
      ["class", 1, false],
      ["note", GROUP_CAP, true],
      ["transcript", 1, false],
    ]);
  });
  test("only known tabs are accepted from the address", () => {
    expect(parseClassTab("record")).toBe("record");
    expect(parseClassTab("nope")).toBeUndefined();
    expect(parseClassTab(["type"])).toBeUndefined();
  });
});
