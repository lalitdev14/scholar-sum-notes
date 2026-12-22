/**
 * Content duplicate check for shared class slides: a small text fingerprint of a deck and the
 * similarity between two fingerprints. Plain functions with no imports, so the browser (which
 * extracts the text and computes the fingerprint) and the server (which compares it with the
 * class's shared decks) use exactly the same code.
 *
 * - Words are normalised (Unicode-folded, lower case, letters and digits only).
 * - Each page is cut into 5-word shingles (a page shorter than 5 words is one shingle), so
 *   reordering slides doesn't change the set.
 * - A 128-value MinHash over the shingle hashes estimates the Jaccard similarity of two decks.
 * - Per-page text hashes catch decks whose pages are the same but reordered or partly reused.
 * - The similarity of two decks is the larger of the two estimates.
 */

export const SHINGLE_SIZE = 5;
export const MINHASH_SIZE = 128;
/** Decks with fewer words than this (e.g. scanned images) skip the content check. */
export const MIN_WORDS_FOR_CONTENT_CHECK = 40;
/** A page needs this many words for its text hash to count. */
export const MIN_WORDS_PER_PAGE_HASH = 3;
/** Most page hashes kept in a fingerprint. */
export const MAX_FINGERPRINT_PAGES = 1000;
/** Percent match at or above which a share is blocked as a duplicate. */
export const BLOCK_PERCENT = 90;
/** Percent match at or above which the uploader is warned ("is this an updated version?"). */
export const WARN_PERCENT = 70;

export type TextFingerprint = {
  v: 1;
  /** MinHash signature: MINHASH_SIZE unsigned 32-bit values (empty when the deck has no text). */
  minhash: number[];
  /** Hashes of each page's normalised text (pages with too few words left out). */
  pages: number[];
  /** Number of words in the deck. */
  words: number;
};

/** Lower-case words of a text: accents folded, punctuation and symbols dropped. */
export function normaliseWords(text: string): string[] {
  return text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** k-word shingles of a word list; fewer than k words make a single shingle. */
export function shingles(words: string[], size = SHINGLE_SIZE): string[] {
  if (words.length === 0) return [];
  if (words.length <= size) return [words.join(" ")];
  const out: string[] = [];
  for (let i = 0; i + size <= words.length; i++) out.push(words.slice(i, i + size).join(" "));
  return out;
}

/** 32-bit FNV-1a hash of a string (as an unsigned integer). */
export function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** MurmurHash3's finaliser: mixes the bits of a 32-bit value. */
function fmix32(value: number): number {
  let h = value >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const SEEDS = Array.from({ length: MINHASH_SIZE }, (_, i) => fmix32(Math.imul(i + 1, 0x9e3779b9)));

/** MinHash signature of a set of 32-bit hashes (empty for an empty set). */
export function minhash(hashes: Iterable<number>, size = MINHASH_SIZE): number[] {
  const mins = new Array<number>(size).fill(0xffffffff);
  let any = false;
  for (const h of hashes) {
    any = true;
    for (let i = 0; i < size; i++) {
      const v = fmix32((h ^ SEEDS[i]!) >>> 0);
      if (v < mins[i]!) mins[i] = v;
    }
  }
  return any ? mins : [];
}

/** Fingerprint of a deck from the text of each of its pages (slides). */
export function fingerprintPages(pages: string[]): TextFingerprint {
  const shingleHashes = new Set<number>();
  const pageHashes: number[] = [];
  let words = 0;
  for (const page of pages) {
    const w = normaliseWords(page);
    words += w.length;
    for (const s of shingles(w)) shingleHashes.add(hash32(s));
    if (w.length >= MIN_WORDS_PER_PAGE_HASH && pageHashes.length < MAX_FINGERPRINT_PAGES)
      pageHashes.push(hash32(w.join(" ")));
  }
  return { v: 1, minhash: minhash(shingleHashes), pages: pageHashes, words };
}

/** True when a deck has too little text to compare (only exact copies are detected). */
export function isLowText(fp: Pick<TextFingerprint, "words"> | null | undefined): boolean {
  return !fp || fp.words < MIN_WORDS_FOR_CONTENT_CHECK;
}

/** Estimated Jaccard similarity (0–1) of two MinHash signatures. */
export function minhashSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let same = 0;
  for (let i = 0; i < a.length; i++) if (a[i] === b[i]) same++;
  return same / a.length;
}

/** Jaccard similarity (0–1) of two decks' page-hash sets. */
export function pageSimilarity(a: number[], b: number[]): number {
  const sa = new Set(a);
  const sb = new Set(b);
  if (!sa.size || !sb.size) return 0;
  let both = 0;
  for (const h of sa) if (sb.has(h)) both++;
  return both / (sa.size + sb.size - both);
}

/** Similarity (0–1) of two decks; 0 when either has too little text to compare. */
export function similarity(a: TextFingerprint | null, b: TextFingerprint | null): number {
  if (!a || !b || isLowText(a) || isLowText(b)) return 0;
  return Math.max(minhashSimilarity(a.minhash, b.minhash), pageSimilarity(a.pages, b.pages));
}

/** Similarity as a whole percentage (what the user sees and what the thresholds use). */
export function similarityPercent(score: number): number {
  return Math.round(Math.min(1, Math.max(0, score)) * 100);
}

export type ContentDecision = "block" | "warn" | "ok";

/** ≥ 90% blocked, 70–89% warned, below 70% fine. */
export function decideContent(percent: number): ContentDecision {
  if (percent >= BLOCK_PERCENT) return "block";
  if (percent >= WARN_PERCENT) return "warn";
  return "ok";
}

/** The most similar deck and its percentage, or null when none can be compared. */
export function closestDeck<T>(
  fp: TextFingerprint | null,
  decks: readonly T[],
  fingerprintOf: (deck: T) => TextFingerprint | null,
): { deck: T; percent: number } | null {
  if (!fp || isLowText(fp)) return null;
  let best: { deck: T; percent: number } | null = null;
  for (const deck of decks) {
    const percent = similarityPercent(similarity(fp, fingerprintOf(deck)));
    if (!best || percent > best.percent) best = { deck, percent };
  }
  return best && best.percent > 0 ? best : null;
}

const isUint32 = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 0xffffffff;

/** A fingerprint from untrusted input (request or database), or null if it isn't one. */
export function parseFingerprint(value: unknown): TextFingerprint | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const { minhash: mh, pages, words } = v;
  if (v["v"] !== 1 || !Array.isArray(mh) || !Array.isArray(pages)) return null;
  if (!(mh.length === 0 || mh.length === MINHASH_SIZE) || !mh.every(isUint32)) return null;
  if (pages.length > MAX_FINGERPRINT_PAGES || !pages.every(isUint32)) return null;
  if (typeof words !== "number" || !Number.isInteger(words) || words < 0 || words > 10_000_000)
    return null;
  return { v: 1, minhash: mh as number[], pages: pages as number[], words };
}
