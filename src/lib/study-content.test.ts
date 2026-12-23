import { describe, expect, test } from "bun:test";
import {
  BACK_MAX,
  cardFromQuestion,
  dropNearDuplicates,
  fitNotes,
  isNearDuplicate,
  parseAiCards,
  parseAiQuestions,
  shuffleOptions,
  type TestQuestion,
} from "./study-content";

const c = (front: string, back = "An answer") => ({ front, back });

describe("AI cards", () => {
  test("keeps good cards and drops malformed ones", () => {
    const cards = parseAiCards({
      cards: [
        { question: " What is a stack? ", answer: "Last in, first out." },
        { question: "", answer: "x" },
        { question: "No answer", answer: "   " },
        { question: "Number", answer: 4 },
        { question: "x".repeat(501), answer: "x" },
        { question: "Too long", answer: "x".repeat(BACK_MAX + 1) },
        null,
        "text",
      ],
    });
    expect(cards).toEqual([c("What is a stack?", "Last in, first out.")]);
  });

  test("anything that isn't a list of cards gives none", () => {
    for (const bad of [null, undefined, "x", 3, [], {}, { cards: "x" }, { cards: null }])
      expect(parseAiCards(bad)).toEqual([]);
  });

  test("removes control characters the database refuses", () => {
    expect(parseAiCards({ cards: [{ question: "a\u0000b", answer: "c\r\nd\u0007" }] })).toEqual([
      c("ab", "c\nd"),
    ]);
  });
});

describe("near-duplicate cards", () => {
  test("same question with other case, spacing, marks or punctuation", () => {
    expect(isNearDuplicate(c("What is  a **Stack**?"), c("what is a stack", "Other"))).toBe(true);
  });

  test("the same thing asked in other words with a similar answer", () => {
    expect(
      isNearDuplicate(
        c("What is the worst-case running time of quicksort?", "Quadratic time, on sorted input"),
        c("Worst case running time of quicksort", "Quadratic time on already sorted input"),
      ),
    ).toBe(true);
  });

  test("questions that differ in what matters are kept", () => {
    const different: [ReturnType<typeof c>, ReturnType<typeof c>][] = [
      [
        c("What does BFS use to store nodes?", "A queue"),
        c("What does DFS use to store nodes?", "A stack"),
      ],
      [
        c("What is $2^3$?", "The power equals eight"),
        c("What is $2^4$?", "The power equals sixteen"),
      ],
      [c("Derivative of $x^2+1$?", "Two x"), c("Derivative of $x^2-1$?", "Two x")],
      [
        c("Worst case insertion time in a balanced search tree with many nodes?", "Logarithmic"),
        c("Worst case deletion time in a balanced search tree with many nodes?", "Rebalancing"),
      ],
      [c("Genotype AA", "Homozygous dominant"), c("Genotype aa", "Homozygous recessive")],
    ];
    for (const [a, b] of different) expect(isNearDuplicate(a, b)).toBe(false);
  });

  test("drops repeats of existing cards and within the new ones", () => {
    const kept = dropNearDuplicates(
      [c("What is a heap?"), c("What is a queue?"), c("what is a QUEUE")],
      [c("What is a heap")],
    );
    expect(kept.map((k) => k.front)).toEqual(["What is a queue?"]);
  });
});

describe("AI questions", () => {
  const q = (over: object = {}) => ({
    question: "Capital of France?",
    options: ["Paris", "Rome", "Madrid", "Berlin"],
    answer_index: 0,
    explanation: "Paris is the capital.",
    ...over,
  });

  test("drops every kind of malformed question", () => {
    const bad = [
      q({ options: ["Paris", "Rome", "Madrid"] }),
      q({ options: ["Paris", "Rome", "Madrid", "Berlin", "Oslo"] }),
      q({ options: ["Paris", "paris ", "Madrid", "Berlin"] }),
      q({ options: ["Paris", "", "Madrid", "Berlin"] }),
      q({ options: ["Paris", 2, "Madrid", "Berlin"] }),
      q({ answer_index: 4 }),
      q({ answer_index: -1 }),
      q({ answer_index: 1.5 }),
      q({ answer_index: "0" }),
      q({ explanation: "" }),
      q({ question: " " }),
      null,
    ];
    for (const b of bad) expect(parseAiQuestions({ questions: [b] }, 5)).toEqual([]);
    expect(parseAiQuestions({ questions: [...bad, q()] }, 5)).toHaveLength(1);
    expect(parseAiQuestions({ questions: "none" }, 5)).toEqual([]);
  });

  test("options that differ only in meaningful case or signs are distinct", () => {
    const [genes] = parseAiQuestions(
      { questions: [q({ options: ["AA", "Aa", "aa", "None"] })] },
      5,
    );
    expect(genes?.options).toEqual(["AA", "Aa", "aa", "None"]);
    expect(
      parseAiQuestions({ questions: [q({ options: ["$n$", "$n!$", "$-n$", "$n^2$"] })] }, 5),
    ).toHaveLength(1);
  });

  test("removes letters in front of options, repeats, and extras over the limit", () => {
    const [first] = parseAiQuestions(
      { questions: [q({ options: ["A) Paris", "B) Rome", "C) Madrid", "D) Berlin"] })] },
      5,
    );
    expect(first?.options).toEqual(["Paris", "Rome", "Madrid", "Berlin"]);
    expect(parseAiQuestions({ questions: [q(), q()] }, 5)).toHaveLength(1);
    const many = Array.from({ length: 12 }, (_, i) => q({ question: `Question ${i}?` }));
    expect(parseAiQuestions({ questions: many }, 10)).toHaveLength(10);
  });

  test("shuffling keeps the right answer right", () => {
    const [one] = parseAiQuestions({ questions: [q({ answer_index: 2 })] }, 1);
    for (let i = 0; i < 100; i++) {
      const s = shuffleOptions(one!);
      expect(s.options[s.answer]).toBe("Madrid");
      expect([...s.options].sort()).toEqual([...one!.options].sort());
    }
    expect(shuffleOptions(one!, () => 1).options).toHaveLength(4);
  });

  test("a missed question becomes a card within the limits", () => {
    const long: TestQuestion = {
      question: "q".repeat(499) + "😀😀",
      options: ["a".repeat(500), "b", "c", "d"],
      answer: 0,
      explanation: "e".repeat(1500),
    };
    const card = cardFromQuestion(long);
    expect(card.front).toBe("q".repeat(499));
    expect(card.back.length).toBeLessThanOrEqual(BACK_MAX);
  });
});

describe("notes sent to the AI", () => {
  test("short notes are sent whole", () => {
    expect(fitNotes(" a\n\n\n\nb  c ")).toEqual({ text: "a\n\nb c", cut: false });
  });

  test("long notes are cut to the limit and still cover start to end", () => {
    const long = Array.from({ length: 5000 }, (_, i) => `line ${i} of the notes`).join("\n");
    const { text, cut } = fitNotes(long, 10_000);
    expect(cut).toBe(true);
    expect(text.length).toBeLessThanOrEqual(10_000);
    expect(text.startsWith("line 0 ")).toBe(true);
    expect(text.endsWith("line 4999 of the notes")).toBe(true);
    expect(text).toMatch(/line 2[0-9]{3} /);
  });
});
