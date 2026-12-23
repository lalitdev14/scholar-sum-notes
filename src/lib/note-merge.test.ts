import { describe, expect, test } from "bun:test";
import { mergeNotes, mergeWithServer } from "@/lib/note-merge";

const p = (...t: string[]) => t.map((x) => `<p>${x}</p>`).join("");
const ul = (...t: string[]) => `<ul>${t.map((x) => `<li><p>${x}</p></li>`).join("")}</ul>`;
const task = (text: string, done = false) =>
  `<li data-checked="${done}" data-type="taskItem"><label><input type="checkbox"${done ? ' checked="checked"' : ""}><span></span></label><div><p>${text}</p></div></li>`;
const tasks = (...items: string[]) => `<ul data-type="taskList">${items.join("")}</ul>`;

/** Merges both ways round and checks that both devices get the same. */
function merge(base: string | null, mine: string, theirs: string) {
  const result = mergeNotes(base, mine, theirs);
  expect(mergeNotes(base, theirs, mine)).toBe(result);
  return result;
}

describe("different places", () => {
  test("edits in different paragraphs are combined", () => {
    const base = p("Cells are small", "Osmosis moves water", "Exam on Friday");
    expect(
      merge(
        base,
        p("Cells are very small", "Osmosis moves water", "Exam on Friday"),
        p("Cells are small", "Osmosis moves water", "Exam on Friday at nine"),
      ),
    ).toBe(p("Cells are very small", "Osmosis moves water", "Exam on Friday at nine"));
  });
  test("edits of different words in one paragraph are combined", () => {
    expect(
      merge(
        p("The quick fox jumps over the dog"),
        p("The quick brown fox jumps over the dog"),
        p("The quick fox jumps over the lazy dog"),
      ),
    ).toBe(p("The quick brown fox jumps over the lazy dog"));
  });
  test("new paragraphs at the start and the end", () => {
    expect(merge(p("Middle"), p("First", "Middle"), p("Middle", "Last"))).toBe(
      p("First", "Middle", "Last"),
    );
  });
  test("one side formats, the other types", () => {
    expect(
      merge(
        p("Mitosis has four phases"),
        p("<strong>Mitosis</strong> has four phases"),
        p("Mitosis has four phases to learn"),
      ),
    ).toBe(p("<strong>Mitosis</strong> has four phases to learn"));
  });
  test("a paragraph made a heading while the other side adds to it", () => {
    expect(merge(p("Week one"), "<h2>Week one</h2>", p("Week one intro"))).toBe(
      "<h2>Week one intro</h2>",
    );
  });
  test("list items and checkboxes", () => {
    expect(merge(ul("one", "two"), ul("one", "two", "three"), ul("zero", "one", "two"))).toBe(
      ul("zero", "one", "two", "three"),
    );
    expect(
      merge(
        tasks(task("Read chapter"), task("Send essay")),
        tasks(task("Read chapter", true), task("Send essay")),
        tasks(task("Read chapter"), task("Send essay to Ana")),
      ),
    ).toBe(tasks(task("Read chapter", true), task("Send essay to Ana")));
  });
  test("lines of code", () => {
    const code = (s: string) => `<pre><code>${s}</code></pre>`;
    expect(merge(code("a\nb\nc"), code("a1\nb\nc"), code("a\nb\nc\nd"))).toBe(code("a1\nb\nc\nd"));
  });
});

describe("the same passage", () => {
  test("both versions stay, one after the other", () => {
    const out = merge(p("Exam on Friday"), p("Exam on Monday"), p("Exam on Tuesday"));
    expect(out).toBe(p("Exam on Monday Tuesday"));
  });
  test("rewritten on both sides: two paragraphs, no heading or label", () => {
    expect(
      merge(p("Old words here"), p("Quite another sentence"), p("Something different instead")),
    ).toBe(p("Quite another sentence", "Something different instead"));
  });
  test("both type at the end of one paragraph", () => {
    expect(merge(p("Notes"), p("Notes alpha one"), p("Notes beta two"))).toBe(
      p("Notes alpha one beta two"),
    );
  });
  test("both add a paragraph at the end", () => {
    expect(merge(p("Notes"), p("Notes", "from phone"), p("Notes", "by laptop"))).toBe(
      p("Notes", "by laptop", "from phone"),
    );
  });
  test("formulas are never cut", () => {
    const out = merge(p("Area $a b$ ok"), p("Area $a + b$ ok"), p("Area $a - b$ ok"));
    expect(out).toContain("$a + b$");
    expect(out).toContain("$a - b$");
  });
});

describe("deleting", () => {
  test("only deleted on one side: gone", () => {
    expect(
      merge(
        p("a one", "b two", "c three"),
        p("a one", "c three"),
        p("a one", "b two", "c three four"),
      ),
    ).toBe(p("a one", "c three four"));
  });
  test("deleted on one side, edited on the other: the edit stays", () => {
    expect(merge(p("Keep", "Water boils at 90"), p("Keep"), p("Keep", "Water boils at 100"))).toBe(
      p("Keep", "Water boils at 100"),
    );
  });
  test("words deleted by one, words inserted among them by the other", () => {
    expect(merge(p("a b c d e"), p("a e"), p("a b new c d e"))).toBe(p("a b new c d e"));
  });
});

describe("the same text on both sides", () => {
  test("added on both sides: once", () => {
    expect(merge(p("x"), p("x", "Same line"), p("x", "Same line"))).toBe(p("x", "Same line"));
    expect(merge(p("x"), p("x", "Same line", "mine"), p("x", "Same line"))).toBe(
      p("x", "Same line", "mine"),
    );
    expect(merge("", p("I am typing"), p("I am typing more"))).toBe(p("I am typing more"));
  });
  test("no base known: nothing deleted, the same blocks once", () => {
    expect(merge(null, p("Title", "left", "End"), p("Title", "right", "End"))).toBe(
      p("Title", "left", "right", "End"),
    );
  });
});

describe("odd content", () => {
  test("old notes in plain markup and empty copies", () => {
    expect(merge("Old line", "Old line", p("Old line", "New"))).toBe(p("Old line", "New"));
    expect(merge("Old line", "Old line\nmore", p("Old line", "New"))).toContain("New");
    expect(merge(null, "", p("a"))).toBe(p("a"));
  });
  test("an old conflict copy merges like any text", () => {
    const old =
      p("mine") + "<hr><p><strong>Conflict copy (server, 1 Dec)</strong></p>" + p("other text");
    expect(merge(old, old + p("end"), p("start") + old)).toBe(p("start") + old + p("end"));
  });
  test("markup it can't read is kept whole", () => {
    const out = merge("<p>a</p>", "<p>a</p><p>x</b> y</p>", "<p>a</p><p>b <em>c</p>");
    expect(out).toContain("<p>a</p><p>x</b> y</p>");
    expect(out).toContain("<p>a</p><p>b <em>c</p>");
  });
  test("a very long note is merged quickly", () => {
    const lines = Array.from({ length: 3000 }, (_, i) => `Line ${i} about topic ${i % 7}`);
    const mine = lines.map((l, i) => (i === 10 ? l + " minetext" : l));
    const theirs = lines.map((l, i) => (i === 2900 ? l + " theirtext" : l));
    const start = performance.now();
    const out = merge(p(...lines), p(...mine), p(...theirs));
    expect(performance.now() - start).toBeLessThan(3000);
    expect(out).toBe(p(...lines.map((l, i) => (i === 10 ? mine[i]! : theirs[i]!))));
  });
});

describe("what was sent before", () => {
  test("text already merged on the server is not added again", () => {
    const [base, sent] = [p("Notes"), p("Notes one")];
    const server = mergeNotes(base, sent, p("Notes", "phone"));
    expect(mergeWithServer(base, [sent], p("Notes one two"), server)).toBe(
      p("Notes one two", "phone"),
    );
  });
  test("text sent and then deleted here does not come back", () => {
    const sent = p("Notes", "typed by mistake");
    expect(mergeWithServer(p("Notes"), [sent], p("Notes"), sent + p("phone"))).toBe(
      p("Notes", "phone"),
    );
  });
});

/* ------------------------------------------------------------------ random edits */

function random(seed: number) {
  let s = seed + 1;
  return (n: number) => {
    s = (s * 48271) % 2147483647;
    return s % n;
  };
}
type Rnd = ReturnType<typeof random>;
type Item = { type: string; words: string[] };
type Doc = Item[];

const TYPES = ["p", "p", "p", "h2", "ul", "task", "code", "quote"];
function html(doc: Doc): string {
  let out = "";
  for (let i = 0; i < doc.length; i++) {
    const { type, words } = doc[i]!;
    const text = words.join(" ");
    if (type === "ul" || type === "task") {
      const items: string[] = [];
      for (; doc[i]?.type === type; i++) items.push(doc[i]!.words.join(" "));
      i--;
      out += type === "ul" ? ul(...items) : tasks(...items.map((t) => task(t)));
    } else if (type === "code") out += `<pre><code>${text}</code></pre>`;
    else if (type === "quote") out += `<blockquote><p>${text}</p></blockquote>`;
    else out += `<${type}>${text}</${type}>`;
  }
  return out;
}
const text = (s: string) =>
  s
    .replace(/<[^>]*>/g, " ")
    .split(/\s+/)
    .filter(Boolean);
/** Bold comes from the word itself, so it survives every edit in the same way. */
const word = (id: string, r: Rnd) => (r(8) ? id : `<strong>${id}</strong>`);

/** One change; returns the words it added. */
function change(doc: Doc, r: Rnd, name: () => string): string[] {
  const at = r(doc.length + 1);
  const item = doc[at];
  const w = name();
  switch (item ? r(7) : 0) {
    case 0:
      doc.splice(at, 0, { type: TYPES[r(TYPES.length)]!, words: [w] });
      return [w];
    case 1:
      doc.splice(at, 1);
      return [];
    case 2:
      item!.words.splice(r(item!.words.length), 1);
      return [];
    case 3: {
      // Split a paragraph with Enter.
      const cut = r(item!.words.length + 1);
      doc.splice(at + 1, 0, { type: item!.type, words: item!.words.splice(cut) });
      return [];
    }
    case 4:
      item!.words.splice(r(item!.words.length + 1), 1, item!.type === "code" ? w : word(w, r));
      return [w];
    default:
      item!.words.splice(r(item!.words.length + 1), 0, item!.type === "code" ? w : word(w, r));
      return [w];
  }
}

/** Every tag closed in the right order, with only what the editor allows inside. */
function expectValid(s: string) {
  const stack: string[] = [];
  let left = s;
  while (left) {
    const m = /^(?:<(\/?)([a-z0-9]+)[^>]*>|([^<]+))/.exec(left);
    if (!m) throw new Error(`broken markup: ${left.slice(0, 80)} in ${s}`);
    left = left.slice(m[0].length);
    const parent = stack[stack.length - 1] ?? "";
    if (m[3]) {
      if (/^(|ul|ol|li|div|blockquote)$/.test(parent)) throw new Error(`loose text in ${s}`);
    } else if (m[1]) {
      if (stack.pop() !== m[2]) throw new Error(`wrong closing tag in ${s}`);
    } else {
      const tag = m[2]!;
      if (parent === "ul" && tag !== "li") throw new Error(`${tag} in a list in ${s}`);
      if (/^(p|h\d|strong|code)$/.test(parent) && !/^(strong|em|br)$/.test(tag))
        throw new Error(`${tag} in ${parent} in ${s}`);
      if (tag !== "input" && tag !== "br" && tag !== "hr") stack.push(tag);
    }
  }
  expect(stack).toEqual([]);
}

const copyOf = (doc: Doc): Doc => doc.map((x) => ({ ...x, words: [...x.words] }));
const RUNS = Number(process.env.MERGE_RUNS ?? 3000);

test("random edits on both sides: every new word once, valid, and both sides agree", () => {
  for (let seed = 0; seed < RUNS; seed++) {
    const r = random(seed);
    let n = 0;
    const base: Doc = Array.from({ length: r(6) }, () => ({
      type: TYPES[r(TYPES.length)]!,
      words: Array.from({ length: r(7) }, () => `b${n++}`),
    }));
    const sides = ["m", "t"].map((side) => {
      const doc = copyOf(base);
      let k = 0;
      const added: string[] = [];
      for (let i = r(6); i >= 0; i--) added.push(...change(doc, r, () => `${side}${k++}x`));
      const now = text(html(doc));
      return { html: html(doc), added: added.filter((w) => now.includes(w)), now };
    });
    const [mine, theirs] = sides as [(typeof sides)[0], (typeof sides)[0]];
    const start = html(base);
    const show = `seed ${seed}\nbase   ${start}\nmine   ${mine.html}\ntheirs ${theirs.html}\n`;
    const out = mergeNotes(start, mine.html, theirs.html);
    const words = text(out);
    const fail = (why: string): never => {
      throw new Error(`${why}\n${show}out    ${out}`);
    };
    try {
      expectValid(out);
    } catch (err) {
      fail(String(err));
    }
    for (const w of [...mine.added, ...theirs.added]) {
      const count = words.filter((x) => x === w).length;
      if (count !== 1) fail(`${w} is there ${count} times`);
    }
    // What neither side deleted is still there.
    for (const w of text(start))
      if (mine.now.includes(w) && theirs.now.includes(w) && !words.includes(w)) fail(`lost ${w}`);
    if (mergeNotes(start, theirs.html, mine.html) !== out) fail("the two sides differ");
    // One side saved the merge: the other side, still on its own text, gets the same and stops.
    const again = text(mergeWithServer(start, [mine.html], mine.html, out));
    for (const w of [...mine.added, ...theirs.added])
      if (again.filter((x) => x === w).length !== 1) fail(`${w} is not there once after a repeat`);
    if (mergeNotes(mine.html, mine.html, out) !== out) fail("not taken over");
  }
}, 120_000);

test("random edits with a few words used over and over: valid, and both sides agree", () => {
  const vocabulary = "the cell water a of plant is energy and light".split(" ");
  for (let seed = 0; seed < RUNS; seed++) {
    const r = random(seed);
    const any = () => vocabulary[r(vocabulary.length)]!;
    const base: Doc = Array.from({ length: 1 + r(5) }, () => ({
      type: TYPES[r(TYPES.length)]!,
      words: Array.from({ length: 1 + r(8) }, any),
    }));
    const edited = () => {
      const doc = copyOf(base);
      for (let i = r(4); i >= 0; i--) change(doc, r, any);
      return html(doc);
    };
    const [mine, theirs] = [edited(), edited()];
    const out = mergeNotes(html(base), mine, theirs);
    expectValid(out);
    if (mergeNotes(html(base), theirs, mine) !== out) throw new Error(`seed ${seed} differs`);
  }
}, 120_000);
