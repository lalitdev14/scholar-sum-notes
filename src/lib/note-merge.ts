/**
 * Merges two copies of a note that both started from the same `base` (pure, no DOM). Works on
 * the editor's HTML: whole blocks first, then list items, then words. The rules:
 *
 *   - edits in different places are combined;
 *   - the same passage changed on both sides: both versions stay, one after the other;
 *   - deleted on one side: deleted, unless the other side edited it (then the edit stays);
 *   - the same text added on both sides stays once;
 *   - what can't be combined safely (unknown markup) is kept whole from both sides.
 *
 * Which copy is called `mine` makes no difference: both devices get the same result.
 */
import { align } from "@/lib/align";
import { toEditorHtml } from "@/lib/note-format";

/** Blocks merge with each other only within one kind. */
type Kind = "text" | "code" | "list" | "tasks" | "item" | "task" | "quote" | "rule" | "other";

type Block = {
  kind: Kind;
  html: string;
  /** Everything before and after the content. */
  open: string;
  close: string;
  /** Blocks inside (lists, items, quotes). */
  children: Block[];
  /** Content of paragraphs, headings and code. */
  inline: string;
  words: string[];
};

/* ------------------------------------------------------------------ reading HTML */

const TAG = /<(\/?)([a-z][a-z0-9]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi;
const VOID = new Set(["br", "hr", "img", "input", "wbr"]);

type Element = { tag: string; open: string; inner: string; close: string };

/** The elements directly inside `html`, or null if there is anything else (text, broken tags). */
function elements(html: string): Element[] | null {
  const found: Element[] = [];
  const stack: string[] = [];
  let open = "";
  let start = 0;
  let end = 0;
  for (const m of html.matchAll(TAG)) {
    const tag = m[2]!.toLowerCase();
    const at = m.index;
    if (!stack.length && html.slice(end, at).trim()) return null;
    if (m[1]) {
      if (stack.pop() !== tag) return null;
      if (!stack.length) {
        found.push({ tag: tagName(open), open, inner: html.slice(start, at), close: m[0] });
        end = at + m[0].length;
      }
    } else if (VOID.has(tag)) {
      if (!stack.length) {
        found.push({ tag, open: m[0], inner: "", close: "" });
        end = at + m[0].length;
      }
    } else {
      if (!stack.length) {
        open = m[0];
        start = at + m[0].length;
      }
      stack.push(tag);
    }
  }
  return stack.length || html.slice(end).trim() ? null : found;
}
const tagName = (open: string) => /^<([a-z0-9]+)/i.exec(open)![1]!.toLowerCase();

const wordsOf = (html: string) =>
  html
    .replace(/<\/(p|h[1-6]|li|pre)>|<br>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .split(/\s+/)
    .filter(Boolean);

function block(kind: Kind, open: string, content: string | Block[], close: string): Block {
  const inline = typeof content === "string" ? content : content.map((c) => c.html).join("");
  const html = open + inline + close;
  return {
    kind,
    html,
    open,
    close,
    inline: typeof content === "string" ? content : "",
    children: typeof content === "string" ? [] : content,
    words: wordsOf(html),
  };
}

function toBlock(el: Element): Block {
  const { tag, open, inner, close } = el;
  const other = () => block("other", open, inner, close);
  if (/^(p|h[1-6])$/.test(tag)) return tokens(inner) ? block("text", open, inner, close) : other();
  if (tag === "hr") return block("rule", open, "", "");
  if (tag === "pre") {
    const code = elements(inner);
    if (code?.length !== 1 || code[0]!.tag !== "code" || code[0]!.inner.includes("<"))
      return other();
    return block("code", open + code[0]!.open, code[0]!.inner, code[0]!.close + close);
  }
  if (tag === "li" && /data-type="taskItem"/.test(open)) {
    // <li><label>…checkbox…</label><div>…</div></li>: the checkbox belongs to the opening part.
    const parts = elements(inner);
    if (parts?.length !== 2 || parts[1]!.tag !== "div") return other();
    const [label, div] = parts as [Element, Element];
    const children = blocks(div.inner);
    const head = open + label.open + label.inner + label.close + div.open;
    return children ? block("task", head, children, div.close + close) : other();
  }
  if (tag === "ul" || tag === "ol" || tag === "li" || tag === "blockquote") {
    const children = blocks(inner);
    if (!children?.length) return other();
    if (tag === "li") return block("item", open, children, close);
    if (tag === "blockquote") return block("quote", open, children, close);
    const kind = /data-type="taskList"/.test(open) ? "tasks" : "list";
    const of = kind === "tasks" ? "task" : "item";
    return children.every((c) => c.kind === of) ? block(kind, open, children, close) : other();
  }
  return other();
}

function blocks(html: string): Block[] | null {
  return elements(html)?.map(toBlock) ?? null;
}

/* ------------------------------------------------------------------ merging blocks */

/** What matching needs to know of a block. */
type Part = { kind: string; html: string; words: readonly string[] };
const isBlank = (b: Part) => b.words.length === 0 && b.kind !== "rule";
const htmlOf = (list: Block[]) => list.map((b) => b.html).join("");
const blockWeight = (html: string) => (html.length < 12 ? 1 : 10 + Math.min(html.length, 200));

/** How alike two texts are, 0 to 1: shared words, or a shared start (a word being typed). */
function likeness(a: readonly string[], b: readonly string[]): number {
  if (!a.length || !b.length) return 0;
  const left = countWords(a);
  let shared = 0;
  for (const w of b) {
    const n = left.get(w) ?? 0;
    if (n) {
      shared++;
      left.set(w, n - 1);
    }
  }
  const [x, y] = [a.join(" "), b.join(" ")];
  let start = 0;
  while (start < x.length && x[start] === y[start]) start++;
  return Math.max((2 * shared) / (a.length + b.length), start / Math.max(x.length, y.length));
}

/** Which block of `b` is a later version of which block of `a`: the same ones, then alike ones. */
export function pairUp(
  a: readonly Part[],
  b: readonly Part[],
  alike: number,
  single: boolean,
): number[] {
  const pairs = align(
    a.map((x) => x.html),
    b.map((x) => x.html),
    blockWeight,
  );
  let from = 0;
  let bFrom = 0;
  for (let i = 0; i <= a.length; i++) {
    if (i < a.length && pairs[i]! < 0) continue;
    const bTo = i < a.length ? pairs[i]! : b.length;
    pairAlike(a, b, from, i, bFrom, bTo, alike, single, pairs);
    from = i + 1;
    bFrom = bTo + 1;
  }
  return pairs;
}

function pairAlike(
  a: readonly Part[],
  b: readonly Part[],
  a0: number,
  a1: number,
  b0: number,
  b1: number,
  alike: number,
  single: boolean,
  pairs: number[],
) {
  const n = a1 - a0;
  const m = b1 - b0;
  if (n <= 0 || m <= 0 || n * m > 40_000) return;
  const score = (x: Part, y: Part) => {
    if (x.kind !== y.kind || isBlank(x) || isBlank(y)) return 0;
    // One block in the same place: a new version of it, however much was rewritten.
    if (single && n === 1 && m === 1) return 1;
    const s = likeness(x.words, y.words);
    return s >= alike ? s : 0;
  };
  const w = m + 1;
  const scores = new Float64Array(n * m);
  const best = new Float64Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) {
      const s = (scores[i * m + j] = score(a[a0 + i]!, b[b0 + j]!));
      best[i * w + j] = Math.max(
        best[(i + 1) * w + j]!,
        best[i * w + j + 1]!,
        s ? best[(i + 1) * w + j + 1]! + s : 0,
      );
    }
  for (let i = 0, j = 0; i < n && j < m;) {
    const s = scores[i * m + j]!;
    if (s && best[i * w + j] === best[(i + 1) * w + j + 1]! + s) pairs[a0 + i++] = b0 + j++;
    else if (best[(i + 1) * w + j]! >= best[i * w + j + 1]!) i++;
    else j++;
  }
}

/** What `side` added after each item of the base (index 0: before the first). */
function additions<T>(pairs: number[], side: readonly T[]): T[][] {
  const gaps: T[][] = Array.from({ length: pairs.length + 1 }, () => []);
  const owner = new Map<number, number>();
  pairs.forEach((j, i) => j >= 0 && owner.set(j, i));
  let gap = 0;
  side.forEach((item, j) => {
    const i = owner.get(j);
    if (i !== undefined) gap = i + 1;
    else gaps[gap]!.push(item);
  });
  return gaps;
}

function mergeBlocks(base: Block[], mine: Block[], theirs: Block[]): Block[] {
  const [b, m, t] = [htmlOf(base), htmlOf(mine), htmlOf(theirs)];
  if (m === t || t === b) return mine;
  if (m === b) return theirs;
  const inMine = pairUp(base, mine, 0.35, true);
  const inTheirs = pairUp(base, theirs, 0.35, true);
  const newMine = additions(inMine, mine);
  const newTheirs = additions(inTheirs, theirs);
  const moved = {
    mine: newMine.flat().map((x) => x.words.join(" ")),
    theirs: newTheirs.flat().map((x) => x.words.join(" ")),
  };
  const out = combine(newMine[0]!, newTheirs[0]!);
  base.forEach((was, i) => {
    const x = inMine[i]! < 0 ? null : mine[inMine[i]!]!;
    const y = inTheirs[i]! < 0 ? null : theirs[inTheirs[i]!]!;
    if (x && y) out.push(...mergeBlock(was, x, y, moved));
    else {
      // Deleted on one side: only an edit on the other side keeps it.
      const left = x ?? y;
      const added = x ? moved.theirs : moved.mine;
      if (left && left.html !== was.html && !isAmong(left, added)) out.push(left);
    }
    out.push(...combine(newMine[i + 1]!, newTheirs[i + 1]!));
  });
  return out;
}

const inOrder = <T extends { html: string }>(a: T, b: T): [T, T] =>
  a.html <= b.html ? [a, b] : [b, a];
const both = (a: Block, b: Block): Block[] => (a.html === b.html ? [a] : inOrder(a, b));

/** The part that only one side changed, else a fixed choice. */
function pick(was: string, mine: string, theirs: string): string {
  if (mine === was) return theirs;
  if (theirs === was || mine === theirs) return mine;
  return mine.length > theirs.length || (mine.length === theirs.length && mine > theirs)
    ? mine
    : theirs;
}

/** The other side has the same text as a new block, maybe with more words after it. */
const isAmong = (b: Block, added: string[]) =>
  added.some((text) => `${text} `.startsWith(`${b.words.join(" ")} `));

type Moved = { mine: string[]; theirs: string[] };

function mergeBlock(was: Block, mine: Block, theirs: Block, moved: Moved): Block[] {
  if (mine.html === theirs.html || theirs.html === was.html) return [mine];
  if (mine.html === was.html) return [theirs];
  if (was.kind !== mine.kind || was.kind !== theirs.kind) return both(mine, theirs);
  // Opening and closing tags belong together (a paragraph made a heading, a ticked checkbox).
  const frame = pick(
    was.open + "\n" + was.close,
    mine.open + "\n" + mine.close,
    theirs.open + "\n" + theirs.close,
  );
  const cut = frame.lastIndexOf("\n");
  const build = (content: string | Block[]) => [
    block(was.kind, frame.slice(0, cut), content, frame.slice(cut + 1)),
  ];
  switch (was.kind) {
    case "text": {
      // Rewritten on both sides: two paragraphs read better than mixed words.
      if (
        likeness(was.words, mine.words) < 0.2 &&
        likeness(was.words, theirs.words) < 0.2 &&
        mine.inline !== theirs.inline
      )
        return both(mine, theirs);
      const [b, m, t] = [tokens(was.inline), tokens(mine.inline), tokens(theirs.inline)];
      return b && m && t ? build(write(mergeTokens(b, m, t, moved, " "))) : both(mine, theirs);
    }
    case "code":
      return build(
        write(
          mergeTokens(lines(was.inline), lines(mine.inline), lines(theirs.inline), moved, "\n"),
        ),
      );
    case "list":
    case "tasks":
    case "quote":
    case "item":
    case "task": {
      const children = mergeBlocks(was.children, mine.children, theirs.children);
      if (!children.length) return [];
      // An item has to start with a paragraph.
      if ((was.kind === "item" || was.kind === "task") && !/^<p[\s>]/.test(children[0]!.html))
        return both(mine, theirs);
      return build(children);
    }
    default:
      return both(mine, theirs);
  }
}

/** Two sides' additions in the same place: what is the same stays once, the rest in turn. */
function combine(one: Block[], two: Block[]): Block[] {
  if (!one.length) return [...two];
  if (!two.length || htmlOf(one) === htmlOf(two)) return [...one];
  const [a, b] = htmlOf(one) <= htmlOf(two) ? [one, two] : [two, one];
  const pairs = pairUp(a, b, 0.5, false);
  const onlyB = additions(pairs, b);
  const out: Block[] = [];
  // Between two shared blocks: first all of one side, then all of the other.
  let run: Block[] = [];
  let runB: Block[] = [...onlyB[0]!];
  const flush = () => {
    out.push(...(htmlOf(run) <= htmlOf(runB) ? [...run, ...runB] : [...runB, ...run]));
    run = [];
    runB = [];
  };
  a.forEach((x, i) => {
    if (pairs[i]! < 0) run.push(x);
    else {
      flush();
      out.push(...sameBlockTwice(x, b[pairs[i]!]!));
    }
    runB.push(...onlyB[i + 1]!);
  });
  flush();
  return out;
}

/** The same new block on both sides, one of them maybe further along. */
function sameBlockTwice(a: Block, b: Block): Block[] {
  if (a.html === b.html) return [a];
  if (a.kind === "list" || a.kind === "tasks" || a.kind === "quote") {
    const [x] = inOrder(a, b);
    return [block(a.kind, x.open, combine(a.children, b.children), x.close)];
  }
  const [x, y] = [a.words.join(" "), b.words.join(" ")];
  if (x === y) return [inOrder(a, b)[1]];
  if (y.startsWith(x) || contains(b.words, a.words)) return [b];
  if (x.startsWith(y) || contains(a.words, b.words)) return [a];
  return both(a, b);
}

/** All of `part`, in order, is in `whole`. */
function contains(whole: readonly string[], part: readonly string[]): boolean {
  let i = 0;
  for (const w of whole) if (w === part[i]) i++;
  return i === part.length;
}

/* ------------------------------------------------------------------ merging words */

type Token = {
  text: string;
  /** Opening tags around it, outermost first. */
  marks: string[];
  /** Where it stood in each copy, to see which words belong next to each other. */
  m?: number;
  t?: number;
};

// A formula ($…$), a space, one Chinese or Japanese character (no spaces there), or a word.
const WORD =
  /\$\S(?:[^$<]{0,200}\S)?\$|(?:\s|&nbsp;)+|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|(?:(?!&nbsp;)[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])+/gu;
const isSpace = (t: Token) => /^(?:\s|&nbsp;)+$/.test(t.text);
const isBreak = (t: Token) => t.text.startsWith("<");

/** Splits a paragraph's content into words with their formatting; null if it can't be read. */
function tokens(html: string): Token[] | null {
  const out: Token[] = [];
  const marks: string[] = [];
  const text = (s: string) => {
    if (s.includes("<")) return false;
    for (const w of s.match(WORD) ?? []) out.push({ text: w, marks: [...marks] });
    return true;
  };
  let end = 0;
  for (const m of html.matchAll(TAG)) {
    if (!text(html.slice(end, m.index))) return null;
    end = m.index + m[0].length;
    const tag = m[2]!.toLowerCase();
    if (m[1]) {
      const open = marks.pop();
      if (!open || tagName(open) !== tag) return null;
    } else if (VOID.has(tag)) out.push({ text: m[0], marks: [...marks] });
    else marks.push(m[0]);
  }
  return text(html.slice(end)) && !marks.length ? out : null;
}

const lines = (code: string): Token[] =>
  (code.match(/\n|[^\n]+/g) ?? []).map((text) => ({ text, marks: [] }));

function write(list: Token[]): string {
  let html = "";
  let open: string[] = [];
  const closeTo = (n: number) => {
    for (const tag of open.slice(n).reverse()) html += `</${tagName(tag)}>`;
    open = open.slice(0, n);
  };
  for (const t of list) {
    let same = 0;
    while (same < open.length && open[same] === t.marks[same]) same++;
    closeTo(same);
    for (const tag of t.marks.slice(same)) html += tag;
    open = [...t.marks];
    html += t.text;
  }
  closeTo(0);
  return html;
}

const tokenWeight = (text: string) => (/^(?:\s|&nbsp;)+$/.test(text) ? 1 : 10 + text.length);

function matchTokens(base: Token[], side: Token[]): number[] {
  const pairs = align(
    base.map((t) => t.text),
    side.map((t) => t.text),
    tokenWeight,
  );
  // A space between two replaced words was replaced with them.
  return pairs.map((j, i) =>
    j >= 0 &&
    isSpace(base[i]!) &&
    i > 0 &&
    i < pairs.length - 1 &&
    pairs[i - 1]! < 0 &&
    pairs[i + 1]! < 0
      ? -1
      : j,
  );
}

function mergeTokens(
  base: Token[],
  mine: Token[],
  theirs: Token[],
  moved: Moved,
  separator: string,
): Token[] {
  const ms = mine.map((x, m): Token => ({ ...x, m }));
  const ts = theirs.map((x, t): Token => ({ ...x, t }));
  const inMine = matchTokens(base, ms);
  const inTheirs = matchTokens(base, ts);
  const newMine = additions(inMine, ms);
  const newTheirs = additions(inTheirs, ts);
  const out: Token[] = [];
  const put = (list: Token[]) => {
    for (const next of list) {
      const last = out[out.length - 1];
      if (last && separator === " ") {
        if (isSpace(last) && isSpace(next)) continue;
        const together =
          (last.m !== undefined && next.m === last.m + 1) ||
          (last.t !== undefined && next.t === last.t + 1);
        if (!together && ![last, next].some((x) => isSpace(x) || isBreak(x)))
          out.push({
            text: " ",
            marks: String(last.marks) === String(next.marks) ? last.marks : [],
          });
      } else if (last && last.text !== "\n" && next.text !== "\n")
        out.push({ text: "\n", marks: [] });
      out.push(next);
    }
  };
  put(combineTokens(newMine[0]!, newTheirs[0]!));
  for (let i = 0; i < base.length; i++) {
    const kept = inMine[i]! >= 0 && inTheirs[i]! >= 0;
    if (kept) {
      const x = ms[inMine[i]!]!;
      const y = ts[inTheirs[i]!]!;
      const marks = pick(base[i]!.marks.join("\n"), x.marks.join("\n"), y.marks.join("\n"));
      put([{ text: x.text, marks: marks ? marks.split("\n") : [], m: x.m!, t: y.t! }]);
    } else {
      // A stretch where at least one side removed something.
      let end = i;
      while (end + 1 < base.length && !(inMine[end + 1]! >= 0 && inTheirs[end + 1]! >= 0)) end++;
      const edit =
        editedInside(base, i, end, inMine, newMine, inTheirs, newTheirs, ts, moved.mine) ??
        editedInside(base, i, end, inTheirs, newTheirs, inMine, newMine, ms, moved.theirs);
      if (edit) {
        put(edit);
        put(combineTokens(newMine[end + 1]!, newTheirs[end + 1]!));
        i = end;
        continue;
      }
    }
    put(combineTokens(newMine[i + 1]!, newTheirs[i + 1]!));
  }
  const edge = (list: Token[]) => list.length > 0 && isSpace(list[0]!);
  if (separator === " " && edge(out) && !edge(mine) && !edge(theirs)) out.shift();
  return out;
}

/**
 * One side deleted a whole stretch in which the other side changed something: the stretch as the
 * other side has it. Null when that isn't what happened, or when the words were only moved (a
 * paragraph split in two), which would show them twice.
 */
function editedInside(
  base: Token[],
  from: number,
  to: number,
  gone: number[],
  goneNew: Token[][],
  there: number[],
  thereNew: Token[][],
  side: Token[],
  moved: string[],
): Token[] | null {
  for (let i = from; i <= to; i++) {
    if (gone[i]! >= 0 || (i < to && goneNew[i + 1]!.length)) return null;
  }
  const kept: Token[] = [];
  let changed = false;
  for (let i = from; i <= to; i++) {
    if (there[i]! >= 0) kept.push(side[there[i]!]!);
    if (i < to && thereNew[i + 1]!.length) {
      changed = true;
      kept.push(...thereNew[i + 1]!);
    }
  }
  if (!changed) return null;
  const words = wordsOf(write(base.slice(from, to + 1))).join(" ");
  return moved.some((text) => text.includes(words)) ? null : kept;
}

function combineTokens(one: Token[], two: Token[]): Token[] {
  if (!one.length) return two;
  if (!two.length) return one;
  const text = (list: Token[]) => list.map((t) => t.text).join("");
  const words = (list: Token[]) => list.filter((t) => !isSpace(t)).map((t) => t.text);
  if (text(one) === text(two)) {
    // The same words, maybe formatted on one side only.
    const [x, y] = [write(one), write(two)];
    return x.length > y.length || (x.length === y.length && x >= y) ? one : two;
  }
  // The spaces around the words only decide when the words are the same.
  const order = (list: Token[]) => `${write(list).trim()}\n${write(list)}`;
  const [a, b] = order(one) <= order(two) ? [one, two] : [two, one];
  if (contains(words(b), words(a))) return b;
  if (contains(words(a), words(b))) return a;
  // Mostly the same words: keep those once.
  if (likeness(words(a), words(b)) >= 0.5 && words(a).some((w) => words(b).includes(w))) {
    const pairs = matchTokens(a, b);
    const onlyB = additions(pairs, b);
    const out = [...onlyB[0]!];
    a.forEach((x, i) => {
      out.push(pairs[i]! < 0 ? x : { ...x, ...b[pairs[i]!]!, ...definedPlaces(x) });
      out.push(...onlyB[i + 1]!);
    });
    return out;
  }
  return [...a, ...b];
}
const definedPlaces = (t: Token) => ({
  ...(t.m !== undefined ? { m: t.m } : {}),
  ...(t.t !== undefined ? { t: t.t } : {}),
});

/* ------------------------------------------------------------------ notes */

export const sameNote = (a: string, b: string) => a.trim() === b.trim();

/** Merges two copies that started from `base` (null: not known, then nothing is deleted). */
export function mergeNotes(base: string | null, mine: string, theirs: string): string {
  if (sameNote(mine, theirs)) return theirs;
  if (base !== null) {
    if (sameNote(theirs, base)) return mine;
    if (sameNote(mine, base)) return theirs;
  }
  const [b, m, t] = [base ?? "", mine, theirs].map((x) => blocks(toEditorHtml(x)));
  if (m && t) return htmlOf(mergeBlocks(b ?? [], m, t));
  // Not something the editor wrote: keep all of both.
  if (mine.includes(theirs)) return mine;
  if (theirs.includes(mine)) return theirs;
  const [x, y] = [toEditorHtml(mine), toEditorHtml(theirs)];
  return x <= y ? x + y : y + x;
}

function countWords(words: readonly string[]): Map<string, number> {
  const count = new Map<string, number>();
  for (const w of words) count.set(w, (count.get(w) ?? 0) + 1);
  return count;
}

/**
 * Is everything that `sent` changed since `base` in the server's copy? Then it reached the
 * server, although the answer got lost, and others may have edited it since.
 */
function reached(base: string | null, sent: string, server: string): boolean {
  if (sameNote(mergeNotes(base, sent, server), server)) return true;
  // Someone changed it since: then at least every word typed here is there.
  const [before, after, now] = [base ?? "", sent, server].map((x) =>
    countWords(wordsOf(toEditorHtml(x))),
  );
  const typed = [...after!].filter(([word, n]) => n > (before!.get(word) ?? 0));
  return typed.length > 0 && typed.every(([word, n]) => (now!.get(word) ?? 0) >= n);
}

/**
 * Merges `mine` into the copy from the server. `sent` are earlier versions of `mine` that may
 * have reached the server without an answer (oldest first). One that did is a better starting
 * point than `base`, because it knows what was changed here since.
 */
export function mergeWithServer(
  base: string | null,
  sent: readonly string[],
  mine: string,
  server: string,
): string {
  const from = [...sent].reverse().find((s) => reached(base, s, server));
  return mergeNotes(from ?? base, mine, server);
}
