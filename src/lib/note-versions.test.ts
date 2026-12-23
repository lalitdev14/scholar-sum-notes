import { describe, expect, test } from "bun:test";
import {
  countNoteWords,
  isHistoryMissing,
  visibleNoteText,
  wordChangeLabel,
  withWordChanges,
  wordsLabel,
} from "./note-versions";

describe("countNoteWords", () => {
  // The same samples are checked against note_visible_text() in the SQL test.
  const samples: [string, number][] = [
    ["", 0],
    ["<p></p>", 0],
    ["<p>&nbsp;</p><hr>", 0],
    ["plain old note", 3],
    ["  spaced\n\nout\ttext ", 3],
    ["if a < b and c > d then", 9],
    ["<p>One two</p><p>three</p>", 3],
    ["<p>half<strong>bold</strong> word</p>", 2],
    ["<h2>Title</h2><ul><li><p>a</p></li><li><p>b c</p></li></ul>", 4],
    ['<p style="text-align: center">line<br>break</p>', 2],
    ["<p>no&nbsp;break\u00a0space</p>", 3],
    ["<P CLASS='x'>Upper</P><P>case</P>", 2],
    ["<p>naïve 微積分 ∫x²dx</p>", 3],
  ];
  for (const [content, words] of samples)
    test(JSON.stringify(content), () => expect(countNoteWords(content)).toBe(words));

  test("visible text has no tags", () =>
    expect(visibleNoteText("<h1>Limits</h1><p>x <em>→</em> 0</p>")).toBe("Limits x → 0"));
});

describe("labels", () => {
  test("words", () => {
    expect(wordsLabel(0)).toBe("0 words");
    expect(wordsLabel(1)).toBe("1 word");
    expect(wordsLabel(1234)).toBe("1,234 words");
  });
  test("change", () => {
    expect(wordChangeLabel(12, 10)).toBe("+2 words");
    expect(wordChangeLabel(9, 10)).toBe("−1 word");
    expect(wordChangeLabel(5, 5)).toBe("Same length");
    expect(wordChangeLabel(0, 1500)).toBe("−1,500 words");
  });
  test("each version is compared with the next older one", () => {
    expect(withWordChanges([{ words: 3 }, { words: 10 }, { words: 8 }])).toEqual([
      { words: 3, change: "−7 words" },
      { words: 10, change: "+2 words" },
      { words: 8, change: null },
    ]);
    expect(withWordChanges([])).toEqual([]);
  });
});

test("isHistoryMissing only for a missing table", () => {
  expect(isHistoryMissing({ code: "PGRST205" })).toBe(true);
  expect(isHistoryMissing({ code: "42P01" })).toBe(true);
  expect(isHistoryMissing({ code: "42501" })).toBe(false);
  expect(isHistoryMissing(new Error("Failed to fetch"))).toBe(false);
  expect(isHistoryMissing(null)).toBe(false);
});
