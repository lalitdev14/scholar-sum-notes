import { describe, expect, test } from "bun:test";
import { align, alignSimilar } from "./align";
import { mergeNotes } from "./note-merge";

function random(seed: number) {
  let s = seed;
  return () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
}

/** Length of the longest common subsequence, the slow and certain way. */
function lcs(a: string[], b: string[]): number {
  let row = new Array<number>(b.length + 1).fill(0);
  for (const x of a) {
    const next = [0];
    b.forEach((y, j) => next.push(x === y ? row[j]! + 1 : Math.max(row[j + 1]!, next[j]!)));
    row = next;
  }
  return row[b.length]!;
}

describe("alignSimilar", () => {
  test("matches as much as the exact comparison, in order", () => {
    const rnd = random(11);
    const list = () =>
      Array.from({ length: Math.floor(rnd() * 14) }, () => "abcd"[Math.floor(rnd() * 4)]!);
    for (let run = 0; run < 3000; run++) {
      const [a, b] = [list(), list()];
      const out = new Array<number>(a.length).fill(-1);
      alignSimilar(a, b, 0, a.length, 0, b.length, out);
      const matched = out.filter((j) => j >= 0);
      expect(matched).toEqual([...new Set(matched)].sort((x, y) => x - y));
      out.forEach((j, i) => j >= 0 && expect(b[j]).toBe(a[i]!));
      expect(matched.length).toBe(lcs(a, b));
    }
  });
});

describe("long text in which every word occurs more than once", () => {
  const rnd = random(7);
  const half = Array.from({ length: 5000 }, () => `w${Math.floor(rnd() ** 3 * 4000)}`);
  const words = [...half, ...half];
  const p = (list: string[]) => `<p>${list.join(" ")}</p>`;

  test("is still lined up", () => {
    const pairs = align(words, ["new", ...words, "end"]);
    expect(pairs.every((j, i) => j === i + 1)).toBe(true);
  });

  test("edits on both sides are combined and the paragraph isn't doubled", () => {
    const mine = [...words.slice(0, 5000), "MINE", ...words.slice(5000)];
    const theirs = ["FIRST", ...words, "LAST"];
    const want = p(["FIRST", ...mine, "LAST"]);
    expect(mergeNotes(p(words), p(mine), p(theirs))).toBe(want);
    expect(mergeNotes(p(words), p(theirs), p(mine))).toBe(want);
  });
});
