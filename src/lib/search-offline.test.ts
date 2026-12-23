import { describe, expect, test } from "bun:test";
import type { PersistedQuery } from "./offline/persist";
import { buildDeviceLibrary, searchDevice } from "./search-offline";

const read = (queryKey: string[], data: unknown, updatedAt = 1): PersistedQuery => ({
  queryKey,
  data,
  updatedAt,
});
const bio = { id: "c1", subject: "Biology", code: "BIO-1", professor: "Cell", term: "Fall" };
const chem = { id: "c2", subject: "Chemistry", code: "", professor: "Bond", term: "Fall" };
const find = (
  reads: PersistedQuery[],
  q: string,
  unsynced: { classId: string; content: string }[] = [],
) =>
  searchDevice(buildDeviceLibrary(reads, unsynced), q).flatMap((g) =>
    g.results.map((r) => `${g.kind}:${r.id}`),
  );

describe("offline search", () => {
  const reads = [
    read(["my-enrollments"], ["c1", "c2"]),
    read(["class", "c1"], bio),
    read(["class", "c2"], chem),
    read(["my-note", "c1"], {
      id: "n1",
      content: "<p>enzyme rate</p>",
      summary: "About enzymes",
      key_points: ["Heat"],
      updated_at: "2026-02-01",
    }),
    read(
      ["handwriting", "c2"],
      [{ id: "p1", transcript: "enzyme sketch", notebook_title: "Lab", strokes: [1] }],
    ),
    read(["recordings", "c2"], [{ id: "t1", title: "Week 1", transcript: "an enzyme is" }]),
  ];

  test("covers every kind that is cached", () => {
    expect(find(reads, "enzyme")).toEqual([
      "note:n1",
      "summary:n1",
      "handwriting:p1",
      "transcript:t1",
    ]);
    expect(find(reads, "chemis")).toEqual(["class:c2"]);
    expect(find(reads, "nowhere")).toEqual([]);
    expect(find([], "enzyme")).toEqual([]);
  });
  test("the newest copy of a note wins, whichever read holds it", () => {
    const older = { class_id: "c1", content: "<p>old words</p>", updated_at: "2026-01-01" };
    const lib = read(["my-notes-library"], { classes: [bio], notes: [older], transcripts: [] }, 9);
    expect(find([...reads, lib], "old words")).toEqual([]);
    expect(find([...reads, lib], "enzyme rate")).toEqual(["note:n1"]);
  });
  test("notes typed offline replace the cached copy", () => {
    const typed = [{ classId: "c1", content: "<p>typed offline</p>" }];
    expect(find(reads, "typed offline", typed)).toEqual(["note:n1"]);
    expect(find(reads, "enzyme rate", typed)).toEqual([]);
  });
  test("a transcript opened from My notes is searchable", () => {
    const lib = {
      classes: [bio],
      notes: [],
      transcripts: [{ id: "t9", class_id: "c1", title: "Week 9", created_at: "2026-01-01" }],
    };
    const saved = [read(["transcript-text", "t9"], "mitosis"), read(["my-notes-library"], lib, 2)];
    expect(find(saved, "mitosis")).toEqual(["transcript:t9"]);
    expect(find(saved, "week 9")).toEqual(["transcript:t9"]);
  });
  test("dashboard cards are enough to find a note; classes left are not shown", () => {
    const cards = read(
      ["classes"],
      [
        { ...bio, myNote: { class_id: "c1", content: "<p>osmosis</p>", summary: "" } },
        { ...chem, myNote: { class_id: "c2", content: "<p>osmosis</p>", summary: "" } },
      ],
    );
    expect(find([cards, read(["my-enrollments"], ["c1"])], "osmosis")).toEqual(["note:c1"]);
  });
});
