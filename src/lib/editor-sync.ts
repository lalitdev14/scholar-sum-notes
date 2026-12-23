/**
 * Puts a changed text into the open editor by touching only what differs, however many places
 * that is, so the cursor and the selection stay where the student left them.
 */
import type { Mark, Node as DocNode } from "@tiptap/pm/model";
import { TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { align } from "@/lib/align";
import { pairUp } from "@/lib/note-merge";

/** Replace `from`-`to` of the old document by `newFrom`-`newTo` of the new one. */
type Range = { from: number; to: number; newFrom: number; newTo: number };
type Frame = { pos: number; node: DocNode };

type Piece = { key: string; size: number };

/** Text cut into single characters with their formatting, and the other inline things. */
function pieces(node: DocNode): Piece[] {
  const out: Piece[] = [];
  const marksKey = (marks: readonly Mark[]) => (marks.length ? JSON.stringify(marks) : "");
  node.forEach((child) => {
    const marks = marksKey(child.marks);
    if (child.isText)
      for (const word of child.text!.match(/./gsu) ?? [])
        out.push({ key: word + marks, size: word.length });
    else out.push({ key: JSON.stringify(child), size: child.nodeSize });
  });
  return out;
}

/** The stretches where two sequences differ, given which items of the first are in the second. */
function gaps(pairs: number[], lengthB: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  let [i0, j0] = [0, 0];
  for (let i = 0; i <= pairs.length; i++) {
    const j = i < pairs.length ? pairs[i]! : lengthB;
    if (j < 0) continue;
    if (i > i0 || j > j0) out.push([i0, i, j0, j]);
    [i0, j0] = [i + 1, j + 1];
  }
  return out;
}

const offsets = (sizes: number[]) => {
  const at = [0];
  for (const size of sizes) at.push(at[at.length - 1]! + size);
  return at;
};

/** Compares the content of two nodes; `a` and `b` are where their content starts. */
function compare(
  oldNode: DocNode,
  newNode: DocNode,
  a: number,
  b: number,
  ranges: Range[],
  frames: Frame[],
) {
  if (oldNode.content.eq(newNode.content)) return;
  if (oldNode.inlineContent && newNode.inlineContent) {
    const [x, y] = [pieces(oldNode), pieces(newNode)];
    const [atX, atY] = [offsets(x.map((p) => p.size)), offsets(y.map((p) => p.size))];
    const pairs = align(
      x.map((p) => p.key),
      y.map((p) => p.key),
    );
    for (const [i0, i1, j0, j1] of gaps(pairs, y.length))
      ranges.push({
        from: a + atX[i0]!,
        to: a + atX[i1]!,
        newFrom: b + atY[j0]!,
        newTo: b + atY[j1]!,
      });
    return;
  }
  const list = (node: DocNode) =>
    node.content.content.map((child) => ({
      child,
      kind: child.type.name,
      html: JSON.stringify(child),
      words: child.textBetween(0, child.content.size, " ").split(/\s+/).filter(Boolean),
    }));
  const [x, y] = [list(oldNode), list(newNode)];
  const [atX, atY] = [
    offsets(x.map((c) => c.child.nodeSize)),
    offsets(y.map((c) => c.child.nodeSize)),
  ];
  const pairs = pairUp(x, y, 0.35, true);
  pairs.forEach((j, i) => {
    if (j < 0 || x[i]!.html === y[j]!.html) return;
    const [was, now] = [x[i]!.child, y[j]!.child];
    if (!was.hasMarkup(now.type, now.attrs, now.marks))
      frames.push({ pos: a + atX[i]!, node: now });
    compare(was, now, a + atX[i]! + 1, b + atY[j]! + 1, ranges, frames);
  });
  for (const [i0, i1, j0, j1] of gaps(pairs, y.length))
    ranges.push({
      from: a + atX[i0]!,
      to: a + atX[i1]!,
      newFrom: b + atY[j0]!,
      newTo: b + atY[j1]!,
    });
}

/** A transaction that turns the document into `next`, or null when nothing differs. */
export function changeTo(state: EditorState, next: DocNode): Transaction | null {
  const { doc, selection } = state;
  if (doc.eq(next)) return null;
  const ranges: Range[] = [];
  const frames: Frame[] = [];
  compare(doc, next, 0, 0, ranges, frames);
  const tr = state.tr;
  for (const { pos, node } of frames) tr.setNodeMarkup(pos, null, node.attrs, node.marks);
  ranges.sort((p, q) => q.from - p.from || q.to - p.to);
  for (const r of ranges) tr.replace(r.from, r.to, next.slice(r.newFrom, r.newTo));
  if (!tr.doc.eq(next)) return null;
  if (selection instanceof TextSelection) {
    // Text that arrives right at the cursor goes after it.
    const at = (pos: number) => tr.doc.resolve(tr.mapping.map(pos, -1));
    const [anchor, head] = [at(selection.anchor), at(selection.head)];
    if (anchor.parent.inlineContent && head.parent.inlineContent)
      tr.setSelection(new TextSelection(anchor, head));
  }
  return tr;
}
