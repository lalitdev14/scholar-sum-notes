import { describe, expect, it } from "bun:test";
import {
  baseCode,
  chooseKeeper,
  duplicateSummary,
  findDuplicateGroups,
  isDuplicatePair,
  isMissingCode,
  normalizeCode,
  normalizeTerm,
  normalizeTitle,
  planDuplicateDrop,
  type DuplicateCandidate,
} from "./class-duplicates";

let n = 0;
function cls(over: Partial<DuplicateCandidate> = {}): DuplicateCandidate {
  n += 1;
  return {
    id: `c${String(n).padStart(3, "0")}`,
    code: `X-${n}`,
    subject: `Subject ${n}`,
    term: "Fall 2026",
    university_id: "u1",
    created_at: `2026-01-${String((n % 28) + 1).padStart(2, "0")}T00:00:00Z`,
    enrolled: 0,
    notes: 0,
    slides: 0,
    ...over,
  };
}

describe("normalizeCode", () => {
  it("ignores case, spaces, dashes and dots", () => {
    for (const c of ["CS-101", "cs 101", "CS101", "c.s. 101", " Cs - 101 ", "CS_101", "CS/101"])
      expect(normalizeCode(c)).toBe("cs101");
  });
  it("handles blanks", () => {
    expect(normalizeCode(null)).toBe("");
    expect(normalizeCode(undefined)).toBe("");
    expect(normalizeCode("   ")).toBe("");
  });
  it("keeps different numbers apart", () => {
    expect(normalizeCode("CS-101")).not.toBe(normalizeCode("CS-102"));
  });
});

describe("isMissingCode", () => {
  it("treats blank and placeholder codes as missing", () => {
    for (const c of [null, "", "  ", "-", "N/A", "n.a.", "TBD", "none"])
      expect(isMissingCode(c)).toBe(true);
    expect(isMissingCode("CS101")).toBe(false);
  });
});

describe("baseCode", () => {
  it("drops a section suffix", () => {
    expect(baseCode("CSCI-GA 1170-001")).toBe("csciga1170");
    expect(baseCode("CSCI-GA 1170")).toBe("csciga1170");
    expect(baseCode("CS101-002")).toBe("cs101");
    expect(baseCode("CS 101 001")).toBe("cs101");
    expect(baseCode("CS 101 Sec 3")).toBe("cs101");
    expect(baseCode("CS 101 (A)")).toBe("cs101");
  });
  it("keeps codes without digits whole", () => {
    expect(baseCode("Intro")).toBe("intro");
    expect(baseCode("")).toBe("");
  });
});

describe("normalizeTitle", () => {
  it("ignores case, punctuation, extra spaces and a trailing plural s", () => {
    expect(normalizeTitle("Fundamental Algorithms")).toBe("fundamental algorithm");
    expect(normalizeTitle("  fundamental   algorithm!! ")).toBe("fundamental algorithm");
    expect(normalizeTitle("Data-Structures")).toBe(normalizeTitle("data structure"));
    expect(normalizeTitle("Intro to C.S.")).toBe(normalizeTitle("intro to c s"));
  });
  it("keeps short words and words ending in ss", () => {
    expect(normalizeTitle("Gas Class")).toBe("gas class");
    expect(normalizeTitle("Physics")).toBe(normalizeTitle("physic"));
  });
  it("folds accents and &", () => {
    expect(normalizeTitle("Économie & Société")).toBe(normalizeTitle("economie and societe"));
  });
  it("handles blanks", () => {
    expect(normalizeTitle(null)).toBe("");
    expect(normalizeTitle("  ...  ")).toBe("");
  });
});

describe("normalizeTerm", () => {
  it("lower-cases and collapses spaces", () => {
    expect(normalizeTerm(" Fall   2026 ")).toBe("fall 2026");
    expect(normalizeTerm(null)).toBe("");
  });
});

describe("isDuplicatePair", () => {
  it("matches the same code written differently", () => {
    expect(
      isDuplicatePair(cls({ code: "CS-101", subject: "A" }), cls({ code: "cs 101", subject: "B" })),
    ).toBe(true);
  });
  it("matches titles when a code is missing", () => {
    expect(
      isDuplicatePair(
        cls({ code: "", subject: "Fundamental Algorithms" }),
        cls({ code: "CSCI-GA 1170", subject: "fundamental algorithm" }),
      ),
    ).toBe(true);
  });
  it("matches titles when codes differ only by section", () => {
    expect(
      isDuplicatePair(
        cls({ code: "CSCI-GA 1170-001", subject: "Fundamental Algorithms" }),
        cls({ code: "CSCI-GA 1170-002", subject: "Fundamental algorithm" }),
      ),
    ).toBe(true);
  });
  it("does not match section variants with different titles", () => {
    expect(
      isDuplicatePair(
        cls({ code: "CS101-001", subject: "Algorithms" }),
        cls({ code: "CS101-002", subject: "Databases" }),
      ),
    ).toBe(false);
  });
  it("does not match the same title under different course codes", () => {
    expect(
      isDuplicatePair(
        cls({ code: "CS-101", subject: "Seminar" }),
        cls({ code: "MATH-101", subject: "Seminar" }),
      ),
    ).toBe(false);
  });
  it("needs the same university (unassigned is its own group)", () => {
    expect(
      isDuplicatePair(
        cls({ code: "CS101", university_id: "u1" }),
        cls({ code: "CS101", university_id: "u2" }),
      ),
    ).toBe(false);
    expect(
      isDuplicatePair(
        cls({ code: "CS101", university_id: null }),
        cls({ code: "CS-101", university_id: "u1" }),
      ),
    ).toBe(false);
    expect(
      isDuplicatePair(
        cls({ code: "CS101", university_id: null }),
        cls({ code: "CS-101", university_id: null }),
      ),
    ).toBe(true);
  });
  it("needs the same term unless either is blank", () => {
    expect(
      isDuplicatePair(
        cls({ code: "CS101", term: "Fall 2026" }),
        cls({ code: "CS-101", term: "Spring 2027" }),
      ),
    ).toBe(false);
    expect(
      isDuplicatePair(
        cls({ code: "CS101", term: "fall  2026" }),
        cls({ code: "CS-101", term: "Fall 2026" }),
      ),
    ).toBe(true);
    expect(
      isDuplicatePair(cls({ code: "CS101", term: "" }), cls({ code: "CS-101", term: "Fall 2026" })),
    ).toBe(true);
  });
  it("never matches two blank codes with blank titles", () => {
    expect(isDuplicatePair(cls({ code: "", subject: "" }), cls({ code: "", subject: "" }))).toBe(
      false,
    );
  });
});

describe("chooseKeeper", () => {
  it("keeps the one with the most notes and slides", () => {
    const a = cls({ notes: 1, slides: 0, created_at: "2026-01-01T00:00:00Z" });
    const b = cls({ notes: 2, slides: 3, created_at: "2026-06-01T00:00:00Z" });
    expect(chooseKeeper([a, b]).id).toBe(b.id);
  });
  it("then the oldest", () => {
    const a = cls({ created_at: "2026-03-01T00:00:00Z" });
    const b = cls({ created_at: "2026-01-01T00:00:00Z" });
    expect(chooseKeeper([a, b]).id).toBe(b.id);
  });
  it("then the smallest id", () => {
    const at = "2026-01-01T00:00:00Z";
    expect(
      chooseKeeper([cls({ id: "b", created_at: at }), cls({ id: "a", created_at: at })]).id,
    ).toBe("a");
  });
});

describe("findDuplicateGroups", () => {
  it("returns nothing when there are no duplicates", () => {
    expect(findDuplicateGroups([cls(), cls(), cls()])).toEqual([]);
  });

  it("groups transitively and marks has-students / drop", () => {
    const a = cls({ code: "CS-101", subject: "Algorithms", enrolled: 3 });
    const b = cls({ code: "cs101", subject: "Algos" });
    const c = cls({ code: "", subject: "algorithms" });
    const other = cls({ code: "MATH-1", subject: "Calculus" });
    const groups = findDuplicateGroups([b, other, c, a]);
    expect(groups).toHaveLength(1);
    const g = groups[0]!;
    expect(new Set(g.members.map((m) => m.id))).toEqual(new Set([a.id, b.id, c.id]));
    expect(g.keepId).toBeNull();
    expect(g.members[0]!.id).toBe(a.id);
    expect(g.members.find((m) => m.id === a.id)!.status).toBe("has-students");
    expect(new Set(g.droppableIds)).toEqual(new Set([b.id, c.id]));
    expect(g.members.find((m) => m.id === b.id)!.duplicateOf[0]).toBe(a.id);
    expect(g.members.find((m) => m.id === b.id)!.duplicateOf).not.toContain(b.id);
  });

  it("keeps one class when every copy is empty", () => {
    const old = cls({ code: "CS-101", created_at: "2025-01-01T00:00:00Z" });
    const mid = cls({ code: "CS 101", created_at: "2025-06-01T00:00:00Z" });
    const young = cls({ code: "cs.101", created_at: "2026-06-01T00:00:00Z" });
    const [g] = findDuplicateGroups([young, mid, old]);
    expect(g!.keepId).toBe(old.id);
    expect(g!.members[0]!.status).toBe("keep");
    expect(g!.droppableIds).toHaveLength(2);
    expect(g!.droppableIds).not.toContain(old.id);
  });

  it("prefers the copy with notes/slides over the oldest", () => {
    const old = cls({ code: "CS-101", created_at: "2025-01-01T00:00:00Z" });
    const used = cls({ code: "CS101", created_at: "2026-01-01T00:00:00Z", slides: 2 });
    const [g] = findDuplicateGroups([old, used]);
    expect(g!.keepId).toBe(used.id);
    expect(g!.droppableIds).toEqual([old.id]);
  });

  it("never offers every class in a group for dropping", () => {
    for (let size = 2; size < 6; size++) {
      const variants = ["DUP-1", "dup 1", "Dup.1", "DUP1", "d-u-p-1"];
      const list = variants.slice(0, size).map((code) => cls({ code, subject: "Dup" }));
      const groups = findDuplicateGroups(list);
      expect(groups).toHaveLength(1);
      expect(groups[0]!.droppableIds.length).toBe(size - 1);
    }
  });

  it("separates universities and terms", () => {
    const groups = findDuplicateGroups([
      cls({ code: "CS101", university_id: "u1" }),
      cls({ code: "CS-101", university_id: "u1" }),
      cls({ code: "CS 101", university_id: "u2" }),
      cls({ code: "CS.101", university_id: "u2", term: "Spring 2027" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.members.every((m) => m.university_id === "u1")).toBe(true);
  });

  it("joins two terms through a blank-term class", () => {
    const groups = findDuplicateGroups([
      cls({ code: "CS101", term: "Fall 2026" }),
      cls({ code: "CS-101", term: "" }),
      cls({ code: "CS 101", term: "Spring 2027" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.members).toHaveLength(3);
  });

  it("keeps extra fields on members", () => {
    const a = { ...cls({ code: "CS-1" }), professor: "Prof. A" };
    const b = { ...cls({ code: "cs1" }), professor: "Prof. B" };
    const [g] = findDuplicateGroups([a, b]);
    expect(g!.members.map((m) => m.professor).sort()).toEqual(["Prof. A", "Prof. B"]);
  });

  it("is fast for thousands of classes", () => {
    const many = Array.from({ length: 4000 }, (_, i) =>
      cls({ code: `C-${i % 2000}`, subject: `Course ${i % 2000}` }),
    );
    const t0 = performance.now();
    const groups = findDuplicateGroups(many);
    expect(groups).toHaveLength(2000);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});

describe("duplicateSummary", () => {
  it("counts groups and droppable classes", () => {
    const groups = findDuplicateGroups([
      cls({ code: "A1" }),
      cls({ code: "a-1" }),
      cls({ code: "a 1" }),
      cls({ code: "B2", enrolled: 1 }),
      cls({ code: "b2" }),
    ]);
    expect(duplicateSummary(groups)).toEqual({
      groups: 2,
      droppable: 3,
      text: "2 duplicate groups, 3 empty duplicates can be dropped",
    });
  });
  it("uses singular words and handles no groups", () => {
    const groups = findDuplicateGroups([cls({ code: "A1" }), cls({ code: "a-1" })]);
    expect(duplicateSummary(groups).text).toBe(
      "1 duplicate group, 1 empty duplicate can be dropped",
    );
    expect(duplicateSummary([]).text).toBe("No duplicate classes found");
  });
});

describe("planDuplicateDrop", () => {
  it("drops empty duplicates and refuses the rest with reasons", () => {
    const keep = cls({ code: "K1", created_at: "2020-01-01T00:00:00Z" });
    const drop = cls({ code: "k-1" });
    const enrolledNow = cls({ code: "k 1", enrolled: 2 });
    const lone = cls({ code: "LONE" });
    const all = [keep, drop, enrolledNow, lone];
    const groups = findDuplicateGroups(all);
    const active = new Set(all.map((c) => c.id));
    const res = planDuplicateDrop(
      groups,
      [drop.id, enrolledNow.id, lone.id, "gone", drop.id],
      active,
    );
    expect(res.drop).toEqual([drop.id]);
    expect(res.refused).toEqual([
      { id: enrolledNow.id, reason: "Now has 2 students" },
      { id: lone.id, reason: "No longer a duplicate" },
      { id: "gone", reason: "Already deleted or not found" },
    ]);
  });

  it("refuses the kept copy when every copy is empty", () => {
    const a = cls({ code: "Q1", created_at: "2020-01-01T00:00:00Z" });
    const b = cls({ code: "q-1" });
    const groups = findDuplicateGroups([a, b]);
    const res = planDuplicateDrop(groups, [a.id, b.id], new Set([a.id, b.id]));
    expect(res.drop).toEqual([b.id]);
    expect(res.refused).toEqual([{ id: a.id, reason: "Kept as the last copy in its group" }]);
  });

  it("uses singular for one student", () => {
    const a = cls({ code: "S1" });
    const b = cls({ code: "s-1", enrolled: 1 });
    const res = planDuplicateDrop(findDuplicateGroups([a, b]), [b.id], new Set([a.id, b.id]));
    expect(res.refused[0]!.reason).toBe("Now has 1 student");
  });
});
