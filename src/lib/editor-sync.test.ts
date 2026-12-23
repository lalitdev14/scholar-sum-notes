import { describe, expect, test } from "bun:test";
import { getSchema } from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Node as DocNode } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { changeTo } from "./editor-sync";

const schema = getSchema([StarterKit, TaskList, TaskItem.configure({ nested: true })]);
type Json = { type: string; content?: Json[]; text?: string; attrs?: object; marks?: Json[] };
const text = (t: string): Json[] => (t ? [{ type: "text", text: t }] : []);
const p = (t: string): Json => ({ type: "paragraph", content: text(t) });
const li = (...content: Json[]): Json => ({ type: "listItem", content });
const ul = (...content: Json[]): Json => ({ type: "bulletList", content });
const task = (t: string, checked = false): Json => ({
  type: "taskItem",
  attrs: { checked },
  content: [p(t)],
});
const doc = (...content: Json[]) => DocNode.fromJSON(schema, { type: "doc", content });

/** Opens `was` with the cursor at "|", changes it to `now`; returns where the cursor is. */
function cursorAfter(was: DocNode, now: DocNode): string {
  let at = -1;
  was.descendants((node, pos) => {
    if (node.isText && node.text!.includes("|")) at = pos + node.text!.indexOf("|");
  });
  let state = EditorState.create({ doc: was });
  state = state.apply(state.tr.delete(at, at + 1));
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, at)));
  const tr = changeTo(state, now)!;
  expect(tr.doc.eq(now)).toBe(true);
  const { $head } = tr.selection;
  const line = $head.parent.textContent;
  return line.slice(0, $head.parentOffset) + "|" + line.slice($head.parentOffset);
}

describe("changing the open text", () => {
  test("nothing to do", () => {
    expect(changeTo(EditorState.create({ doc: doc(p("a")) }), doc(p("a")))).toBeNull();
  });
  test("the cursor stays when paragraphs around it change", () => {
    expect(
      cursorAfter(
        doc(p("one"), p("typing he|re"), p("three")),
        doc(p("zero"), p("one more"), p("typing here"), p("three!"), p("four")),
      ),
    ).toBe("typing he|re");
  });
  test("the cursor stays when its own paragraph changes on both sides of it", () => {
    expect(
      cursorAfter(doc(p("The fox ju|mps over it")), doc(p("The red fox jumps right over it"))),
    ).toBe("The red fox ju|mps right over it");
  });
  test("text that arrives at the cursor goes after it", () => {
    expect(cursorAfter(doc(p("Notes alpha|")), doc(p("Notes alpha beta")))).toBe(
      "Notes alpha| beta",
    );
  });
  test("inside lists, with a box ticked elsewhere", () => {
    expect(
      cursorAfter(
        doc({ type: "taskList", content: [task("read"), task("wri|te")] }),
        doc({ type: "taskList", content: [task("read", true), task("new"), task("write it")] }),
      ),
    ).toBe("wri|te it");
    expect(
      cursorAfter(
        doc(ul(li(p("a"), ul(li(p("dee|p")))))),
        doc(p("x"), ul(li(p("a b"), ul(li(p("deep")), li(p("er")))))),
      ),
    ).toBe("dee|p");
  });

  test("random documents: always exactly the new text, and a cursor that can type", () => {
    let seed = 7;
    const r = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const words = () => Array.from({ length: r(5) }, () => "abcdefg"[r(7)]!.repeat(1 + r(2)));
    const block = (depth = 0): Json => {
      const kind = r(depth > 1 ? 2 : 6);
      if (kind === 2)
        return ul(...Array.from({ length: 1 + r(3) }, () => li(p(words().join(" ")))));
      if (kind === 3) return ul(li(p("n"), block(2), ul(li(p(words().join(" "))))));
      if (kind === 4) return { type: "taskList", content: [task(words().join(" "), r(2) === 0)] };
      if (kind === 5) return { type: "blockquote", content: [block(2)] };
      return p(words().join(" "));
    };
    for (let i = 0; i < 3000; i++) {
      const was = Array.from({ length: 1 + r(5) }, () => block());
      const now = was.flatMap((b) => (r(3) ? [b] : r(2) ? [block()] : r(2) ? [b, block()] : []));
      const [a, b] = [doc(...was), doc(...(now.length ? now : [p("")]))];
      const state = EditorState.create({ doc: a });
      const at = TextSelection.near(a.resolve(r(a.content.size)));
      const tr = changeTo(state.apply(state.tr.setSelection(at)), b);
      if (a.eq(b)) expect(tr).toBeNull();
      else {
        expect(tr?.doc.eq(b)).toBe(true);
        expect(tr!.selection.$head.parent.inlineContent).toBe(true);
      }
    }
  });
});
