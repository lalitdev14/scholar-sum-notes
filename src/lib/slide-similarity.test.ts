import { describe, expect, it } from "bun:test";
import {
  BLOCK_PERCENT,
  MINHASH_SIZE,
  MIN_WORDS_FOR_CONTENT_CHECK,
  WARN_PERCENT,
  closestDeck,
  decideContent,
  fingerprintPages,
  hash32,
  isLowText,
  minhash,
  minhashSimilarity,
  normaliseWords,
  pageSimilarity,
  parseFingerprint,
  shingles,
  similarity,
  similarityPercent,
} from "./slide-similarity";

/** Deterministic "lecture" pages: each page is a distinct run of course-like words. */
const VOCAB =
  "graph vertex edge weight path shortest dijkstra queue priority heap relax distance node tree spanning kruskal prim union find cycle cut flow network capacity residual augment bipartite matching greedy dynamic program table subproblem recurrence optimal memo bound proof invariant loop sort merge quick pivot partition array index search binary hash bucket collision probe chain load factor amortized analysis potential stack push pop".split(
    " ",
  );
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}
function deck(seed: number, pages = 20, wordsPerPage = 40): string[] {
  const r = rng(seed);
  return Array.from({ length: pages }, (_, p) =>
    [
      `Lecture slide ${p + 1}`,
      ...Array.from({ length: wordsPerPage }, () => VOCAB[Math.floor(r() * VOCAB.length)]),
    ].join(" "),
  );
}
const pct = (a: string[], b: string[]) =>
  similarityPercent(similarity(fingerprintPages(a), fingerprintPages(b)));

describe("normaliseWords", () => {
  it("folds case, accents and punctuation", () => {
    expect(normaliseWords("Café — Dijkstra's ALGORITHM, (2nd ed.)!")).toEqual([
      "cafe",
      "dijkstra",
      "s",
      "algorithm",
      "2nd",
      "ed",
    ]);
  });
  it("keeps non-Latin letters and digits", () => {
    expect(normaliseWords("Σ x² = 10 · 数据")).toEqual(["σ", "x2", "10", "数据"]);
  });
  it("returns nothing for empty or symbol-only text", () => {
    expect(normaliseWords("")).toEqual([]);
    expect(normaliseWords(" •••  —  ")).toEqual([]);
  });
});

describe("shingles", () => {
  it("makes overlapping 5-word shingles", () => {
    expect(shingles("a b c d e f g".split(" "))).toEqual(["a b c d e", "b c d e f", "c d e f g"]);
  });
  it("uses one shingle for short pages and none for empty ones", () => {
    expect(shingles(["a", "b"])).toEqual(["a b"]);
    expect(shingles("a b c d e".split(" "))).toEqual(["a b c d e"]);
    expect(shingles([])).toEqual([]);
  });
});

describe("minhash", () => {
  it("has 128 values, is deterministic and order-independent", () => {
    const a = minhash([1, 2, 3, hash32("x")]);
    expect(a).toHaveLength(MINHASH_SIZE);
    expect(minhash([hash32("x"), 3, 2, 1])).toEqual(a);
    expect(a.every((v) => Number.isInteger(v) && v >= 0 && v <= 0xffffffff)).toBe(true);
  });
  it("is empty for an empty set", () => {
    expect(minhash([])).toEqual([]);
    expect(minhashSimilarity([], [])).toBe(0);
  });
  it("estimates Jaccard similarity", () => {
    const base = Array.from({ length: 400 }, (_, i) => hash32(`s${i}`));
    const half = [...base.slice(0, 200), ...Array.from({ length: 200 }, (_, i) => hash32(`t${i}`))];
    // true Jaccard = 200 / 600 ≈ 0.33
    const est = minhashSimilarity(minhash(base), minhash(half));
    expect(est).toBeGreaterThan(0.2);
    expect(est).toBeLessThan(0.47);
  });
});

describe("page hashes", () => {
  it("compare page sets", () => {
    expect(pageSimilarity([1, 2, 3], [3, 2, 1])).toBe(1);
    expect(pageSimilarity([1, 2], [2, 3])).toBeCloseTo(1 / 3);
    expect(pageSimilarity([], [1])).toBe(0);
  });
});

describe("deck similarity thresholds", () => {
  const original = deck(1);

  it("identical decks: 100% → blocked", () => {
    expect(pct(original, [...original])).toBe(100);
    expect(decideContent(pct(original, [...original]))).toBe("block");
  });

  it("same text with different formatting (case, punctuation, spacing): 100% → blocked", () => {
    const reformatted = original.map((p) => `  ${p.toUpperCase().replace(/ /g, " ,  ")} .`);
    expect(pct(original, reformatted)).toBe(100);
  });

  it("reordered slides: 100% → blocked", () => {
    const reordered = [...original].reverse();
    expect(pct(original, reordered)).toBe(100);
    const shuffled = [original[5]!, ...original.slice(0, 5), ...original.slice(6)];
    expect(decideContent(pct(original, shuffled))).toBe("block");
  });

  it("small edit (a typo fixed on one slide): ≥ 90% → blocked", () => {
    const edited = [...original];
    edited[3] = edited[3]!.replace(/\b\w+$/, "corrected");
    const p = pct(original, edited);
    expect(p).toBeGreaterThanOrEqual(BLOCK_PERCENT);
    expect(decideContent(p)).toBe("block");
  });

  it("updated version (2 of 20 slides rewritten, 1 added): 70–89% → warned", () => {
    const fresh = deck(99, 3);
    const updated = [...original];
    updated[4] = fresh[0]!;
    updated[12] = fresh[1]!;
    updated.push(fresh[2]!);
    const p = pct(original, updated);
    expect(p).toBeGreaterThanOrEqual(WARN_PERCENT);
    expect(p).toBeLessThan(BLOCK_PERCENT);
    expect(decideContent(p)).toBe("warn");
  });

  it("heavily changed deck (half the slides new): < 70% → ok", () => {
    const changed = [...original.slice(0, 10), ...deck(7, 10)];
    const p = pct(original, changed);
    expect(p).toBeLessThan(WARN_PERCENT);
    expect(decideContent(p)).toBe("ok");
  });

  it("unrelated decks: < 70% → ok", () => {
    const other = deck(42);
    const p = pct(original, other);
    expect(p).toBeLessThan(WARN_PERCENT);
    expect(decideContent(p)).toBe("ok");
    const prose = Array.from(
      { length: 10 },
      (_, i) =>
        `Supply and demand curves meet at the market equilibrium price number ${i}; consumer surplus and producer surplus change when a tax is introduced by the government in period ${i}.`,
    );
    expect(pct(original, prose)).toBeLessThan(10);
  });
});

describe("thresholds", () => {
  it("blocks at 90, warns from 70 to 89, otherwise ok", () => {
    expect(decideContent(100)).toBe("block");
    expect(decideContent(90)).toBe("block");
    expect(decideContent(89)).toBe("warn");
    expect(decideContent(70)).toBe("warn");
    expect(decideContent(69)).toBe("ok");
    expect(decideContent(0)).toBe("ok");
  });
  it("rounds to whole percent", () => {
    expect(similarityPercent(0.895)).toBe(90);
    expect(similarityPercent(0.694)).toBe(69);
    expect(similarityPercent(2)).toBe(100);
  });
});

describe("low-text decks", () => {
  it("scanned decks (no text) are low text and never match", () => {
    const scanned = fingerprintPages(["", " ", ""]);
    expect(scanned.words).toBe(0);
    expect(isLowText(scanned)).toBe(true);
    expect(similarity(scanned, scanned)).toBe(0);
  });
  it("needs at least the minimum number of words", () => {
    const few = fingerprintPages([
      Array.from({ length: MIN_WORDS_FOR_CONTENT_CHECK - 1 }, (_, i) => `w${i}`).join(" "),
    ]);
    const enough = fingerprintPages([
      Array.from({ length: MIN_WORDS_FOR_CONTENT_CHECK }, (_, i) => `w${i}`).join(" "),
    ]);
    expect(isLowText(few)).toBe(true);
    expect(isLowText(enough)).toBe(false);
    expect(isLowText(null)).toBe(true);
  });
  it("a low-text deck is never compared with others", () => {
    const decks = [{ fp: fingerprintPages(deck(1)) }];
    expect(closestDeck(fingerprintPages(["Title only"]), decks, (d) => d.fp)).toBeNull();
  });
});

describe("closestDeck", () => {
  it("picks the most similar deck", () => {
    const a = { id: "a", fp: fingerprintPages(deck(1)) };
    const b = { id: "b", fp: fingerprintPages(deck(2)) };
    const best = closestDeck(fingerprintPages(deck(2)), [a, b], (d) => d.fp);
    expect(best?.deck.id).toBe("b");
    expect(best?.percent).toBe(100);
  });
  it("skips decks without a fingerprint", () => {
    expect(closestDeck(fingerprintPages(deck(1)), [{ fp: null }], (d) => d.fp)).toBeNull();
  });
});

describe("parseFingerprint", () => {
  it("accepts a real fingerprint (also after a JSON round trip)", () => {
    const fp = fingerprintPages(deck(3));
    expect(parseFingerprint(JSON.parse(JSON.stringify(fp)))).toEqual(fp);
  });
  it("rejects malformed input", () => {
    const fp = fingerprintPages(deck(3));
    expect(parseFingerprint(null)).toBeNull();
    expect(parseFingerprint("x")).toBeNull();
    expect(parseFingerprint({ ...fp, v: 2 })).toBeNull();
    expect(parseFingerprint({ ...fp, minhash: fp.minhash.slice(1) })).toBeNull();
    expect(parseFingerprint({ ...fp, minhash: [...fp.minhash.slice(1), -1] })).toBeNull();
    expect(parseFingerprint({ ...fp, pages: [1.5] })).toBeNull();
    expect(parseFingerprint({ ...fp, pages: new Array(1001).fill(1) })).toBeNull();
    expect(parseFingerprint({ ...fp, words: -1 })).toBeNull();
  });
});
