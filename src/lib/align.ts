/**
 * Lines two sequences up: which items of `a` are still there in `b`, in order. Heavier items
 * (`weight`) count more, so a long paragraph is matched rather than a blank line.
 */
const MAX_CELLS = 4_000_000;
/** The most differences looked for in a stretch too long to compare in full. */
const MAX_EDITS = 2_000;

/** For each item of `a`, its index in `b`, or -1. */
export function align(
  a: readonly string[],
  b: readonly string[],
  weight: (item: string) => number = () => 1,
): number[] {
  const out = new Array<number>(a.length).fill(-1);
  alignRange(a, b, 0, a.length, 0, b.length, weight, out);
  return out;
}

function alignRange(
  a: readonly string[],
  b: readonly string[],
  a0: number,
  a1: number,
  b0: number,
  b1: number,
  weight: (item: string) => number,
  out: number[],
) {
  while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) out[a0++] = b0++;
  while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) out[--a1] = --b1;
  const n = a1 - a0;
  const m = b1 - b0;
  if (!n || !m) return;
  if (n * m > MAX_CELLS) {
    // Too long to compare everything: split at items that occur once on both sides.
    const cuts = uniqueAnchors(a, b, a0, a1, b0, b1);
    let [x, y] = [a0, b0];
    for (const [i, j] of cuts) {
      alignRange(a, b, x, i, y, j, weight, out);
      out[i] = j;
      [x, y] = [i + 1, j + 1];
    }
    if (cuts.length) alignRange(a, b, x, a1, y, b1, weight, out);
    // Everything occurs more than once (the same text pasted twice).
    else alignSimilar(a, b, a0, a1, b0, b1, out);
    return;
  }
  // Heaviest common subsequence.
  const w = m + 1;
  const best = new Float64Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    const value = weight(a[a0 + i]!);
    for (let j = m - 1; j >= 0; j--) {
      const skip = Math.max(best[(i + 1) * w + j]!, best[i * w + j + 1]!);
      const take = a[a0 + i] === b[b0 + j] ? best[(i + 1) * w + j + 1]! + value : -1;
      best[i * w + j] = Math.max(skip, take);
    }
  }
  for (let i = 0, j = 0; i < n && j < m;) {
    if (
      a[a0 + i] === b[b0 + j] &&
      best[i * w + j] === best[(i + 1) * w + j + 1]! + weight(a[a0 + i]!)
    )
      out[a0 + i++] = b0 + j++;
    else if (best[(i + 1) * w + j]! >= best[i * w + j + 1]!) i++;
    else j++;
  }
}

/**
 * Myers' greedy comparison: its cost grows with the number of differences, not with the length,
 * so it can line up two long, mostly equal stretches. Beyond MAX_EDITS nothing is matched.
 */
export function alignSimilar(
  a: readonly string[],
  b: readonly string[],
  a0: number,
  a1: number,
  b0: number,
  b1: number,
  out: number[],
) {
  const n = a1 - a0;
  const m = b1 - b0;
  const max = Math.min(MAX_EDITS, n + m);
  const mid = max + 1;
  // How far into `a` each diagonal got (x - y = k), and that for every number of edits.
  const far = new Int32Array(2 * max + 3);
  const steps: Int32Array[] = [];
  const goesDown = (v: Int32Array, at: number, k: number, d: number) =>
    k === -d || (k !== d && v[at + k - 1]! < v[at + k + 1]!);
  for (let d = 0; d <= max; d++) {
    steps.push(far.slice(mid - d - 1, mid + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = goesDown(far, mid, k, d) ? far[mid + k + 1]! : far[mid + k - 1]! + 1;
      while (x < n && x - k < m && a[a0 + x] === b[b0 + x - k]) x++;
      far[mid + k] = x;
      if (x < n || x - k < m) continue;
      // Reached the end: walk back, noting the equal stretches.
      let y = m;
      x = n;
      for (let e = d; e >= 0; e--) {
        const was = steps[e]!;
        const from = x - y;
        const down = goesDown(was, e + 1, from, e);
        const before = down ? from + 1 : from - 1;
        const px = e ? was[e + 1 + before]! : 0;
        const py = e ? px - before : 0;
        while (x > px && y > py) out[a0 + --x] = b0 + --y;
        [x, y] = [px, py];
      }
      return;
    }
  }
}

function uniqueAnchors(
  a: readonly string[],
  b: readonly string[],
  a0: number,
  a1: number,
  b0: number,
  b1: number,
): [number, number][] {
  const count = (s: readonly string[], from: number, to: number) => {
    const seen = new Map<string, number>();
    for (let i = from; i < to; i++) seen.set(s[i]!, seen.has(s[i]!) ? -1 : i);
    return seen;
  };
  const inA = count(a, a0, a1);
  const inB = count(b, b0, b1);
  const pairs: [number, number][] = [];
  for (const [item, i] of inA) {
    const j = inB.get(item) ?? -1;
    if (i >= 0 && j >= 0) pairs.push([i, j]);
  }
  pairs.sort((x, y) => x[0] - y[0]);
  // Longest run that keeps its order on both sides.
  const tails: number[] = [];
  const previous = new Array<number>(pairs.length).fill(-1);
  pairs.forEach(([, j], k) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[tails[mid]!]![1] < j) lo = mid + 1;
      else hi = mid;
    }
    previous[k] = lo ? tails[lo - 1]! : -1;
    tails[lo] = k;
  });
  const run: [number, number][] = [];
  for (let k = tails.length ? tails[tails.length - 1]! : -1; k >= 0; k = previous[k]!)
    run.unshift(pairs[k]!);
  return run;
}
