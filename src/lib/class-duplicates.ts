/**
 * Duplicate-class detection for Admin → Classes (REQ-2026-12-22-admin-class-roster-and-duplicate-cleanup).
 *
 * Pure functions only, shared by the browser (Duplicates view) and the server (re-check at drop
 * time). Two classes are duplicates when they are in the same university and term (term ignored
 * when either is blank) and
 *  - their normalised course codes match ("CS-101" = "cs 101" = "CS101"), or
 *  - a code is missing, or the codes differ only by a section suffix ("CS101-001" vs
 *    "CS 101 002"), and their normalised titles match ("Fundamental Algorithms" =
 *    "fundamental algorithm").
 * Groups are the connected components of that relation (a blank-term class can join two terms).
 */

export type DuplicateCandidate = {
  id: string;
  code: string | null;
  subject: string | null;
  term: string | null;
  university_id: string | null;
  created_at: string;
  /** Students enrolled (all universities). */
  enrolled: number;
  notes: number;
  slides: number;
};

/** "drop": 0 students and can go; "keep": the copy kept when every copy is empty; "has-students". */
export type DuplicateStatus = "drop" | "keep" | "has-students";

export type DuplicateMember<T extends DuplicateCandidate = DuplicateCandidate> = T & {
  status: DuplicateStatus;
  /** Ids of the other classes in the same group, keeper first. */
  duplicateOf: string[];
};

export type DuplicateGroup<T extends DuplicateCandidate = DuplicateCandidate> = {
  /** Stable key: the ids of the group, sorted and joined. */
  key: string;
  /** Kept class when every copy is empty; null when a copy has students. */
  keepId: string | null;
  members: DuplicateMember<T>[];
  droppableIds: string[];
};

/** Case, spaces, dashes, dots (and other separators) ignored: "CS-101" → "cs101". */
export function normalizeCode(code: string | null | undefined): string {
  return (code ?? "")
    .toLowerCase()
    .replace(/[\s\-._/()]+/g, "")
    .trim();
}

/** True when the code is blank or has no letters/digits ("", "  ", "-", "n/a"). */
export function isMissingCode(code: string | null | undefined): boolean {
  const n = normalizeCode(code);
  return n === "" || n === "na" || n === "tbd" || n === "none";
}

/**
 * The course part of a code without a section suffix: everything up to and including the first
 * separated part that contains a digit. "CSCI-GA 1170-001" → "csciga1170", "CS101-002" →
 * "cs101", "CS 101 Sec 3" → "cs101".
 */
export function baseCode(code: string | null | undefined): string {
  const parts = (code ?? "")
    .toLowerCase()
    .split(/[\s\-._/()]+/)
    .filter(Boolean);
  const i = parts.findIndex((p) => /\d/.test(p));
  return (i === -1 ? parts : parts.slice(0, i + 1)).join("");
}

/**
 * Case, punctuation, extra spaces and a trailing plural "s" ignored:
 * "Fundamental Algorithms!" → "fundamental algorithm". Words of 3 letters or fewer and words
 * ending in "ss" keep their "s".
 */
export function normalizeTitle(title: string | null | undefined): string {
  return (title ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .join(" ");
}

/** Lower-cased term with collapsed spaces; "" when blank. */
export function normalizeTerm(term: string | null | undefined): string {
  return (term ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

type Keys = { code: string; base: string; missing: boolean; title: string; term: string };

function keysOf(c: DuplicateCandidate): Keys {
  return {
    code: normalizeCode(c.code),
    base: baseCode(c.code),
    missing: isMissingCode(c.code),
    title: normalizeTitle(c.subject),
    term: normalizeTerm(c.term),
  };
}

/** Whether two classes (already known to share a university) are duplicates of each other. */
export function isDuplicatePair(a: DuplicateCandidate, b: DuplicateCandidate): boolean {
  if ((a.university_id ?? null) !== (b.university_id ?? null)) return false;
  return pairMatches(keysOf(a), keysOf(b));
}

function pairMatches(a: Keys, b: Keys): boolean {
  if (a.term && b.term && a.term !== b.term) return false;
  if (!a.missing && !b.missing && a.code === b.code) return true;
  if (!a.title || a.title !== b.title) return false;
  return a.missing || b.missing || (a.base !== "" && a.base === b.base);
}

/**
 * The class to keep when every copy in a group is empty: the most notes + slides, then the
 * oldest, then the smallest id (so the choice is stable).
 */
export function chooseKeeper<T extends DuplicateCandidate>(members: T[]): T {
  return [...members].sort(
    (a, b) =>
      b.notes + b.slides - (a.notes + a.slides) ||
      a.created_at.localeCompare(b.created_at) ||
      a.id.localeCompare(b.id),
  )[0]!;
}

/** Groups the classes into duplicate groups (only groups of two or more are returned). */
export function findDuplicateGroups<T extends DuplicateCandidate>(
  classes: T[],
): DuplicateGroup<T>[] {
  const keys = classes.map(keysOf);
  const parent = classes.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };

  // Only classes in the same university sharing a code, course base or title can match.
  const buckets = new Map<string, number[]>();
  const add = (key: string, i: number) => {
    const list = buckets.get(key);
    if (list) list.push(i);
    else buckets.set(key, [i]);
  };
  classes.forEach((c, i) => {
    const uni = c.university_id ?? "-";
    const k = keys[i]!;
    if (!k.missing) add(`${uni}\u0000c\u0000${k.code}`, i);
    if (k.title) add(`${uni}\u0000t\u0000${k.title}`, i);
  });
  for (const list of buckets.values()) {
    for (let x = 0; x < list.length; x++) {
      for (let y = x + 1; y < list.length; y++) {
        const i = list[x]!;
        const j = list[y]!;
        if (find(i) !== find(j) && pairMatches(keys[i]!, keys[j]!)) union(i, j);
      }
    }
  }

  const components = new Map<number, T[]>();
  classes.forEach((c, i) => {
    const r = find(i);
    const list = components.get(r);
    if (list) list.push(c);
    else components.set(r, [c]);
  });

  const groups: DuplicateGroup<T>[] = [];
  for (const members of components.values()) {
    if (members.length < 2) continue;
    const anyStudents = members.some((m) => m.enrolled > 0);
    const keeper = anyStudents ? null : chooseKeeper(members);
    const status = (m: T): DuplicateStatus =>
      m.enrolled > 0 ? "has-students" : keeper && m.id === keeper.id ? "keep" : "drop";
    const rank = { keep: 0, "has-students": 1, drop: 2 } as const;
    const ordered = [...members].sort(
      (a, b) =>
        rank[status(a)] - rank[status(b)] ||
        b.enrolled - a.enrolled ||
        a.created_at.localeCompare(b.created_at) ||
        a.id.localeCompare(b.id),
    );
    const withStatus = ordered.map((m) => ({
      ...m,
      status: status(m),
      duplicateOf: ordered.filter((o) => o.id !== m.id).map((o) => o.id),
    }));
    groups.push({
      key: members
        .map((m) => m.id)
        .sort()
        .join(","),
      keepId: keeper?.id ?? null,
      members: withStatus,
      droppableIds: withStatus.filter((m) => m.status === "drop").map((m) => m.id),
    });
  }
  return groups.sort(
    (a, b) =>
      normalizeTitle(a.members[0]!.subject).localeCompare(normalizeTitle(b.members[0]!.subject)) ||
      a.key.localeCompare(b.key),
  );
}

/** "4 duplicate groups, 6 empty duplicates can be dropped". */
export function duplicateSummary(groups: DuplicateGroup[]): {
  groups: number;
  droppable: number;
  text: string;
} {
  const droppable = groups.reduce((n, g) => n + g.droppableIds.length, 0);
  const g = groups.length;
  const text =
    g === 0
      ? "No duplicate classes found"
      : `${g} duplicate group${g === 1 ? "" : "s"}, ${droppable} empty duplicate${
          droppable === 1 ? "" : "s"
        } can be dropped`;
  return { groups: g, droppable, text };
}

export type DropRefusal = { id: string; reason: string };

/**
 * Server re-check at drop time: which of the requested classes may be dropped now, given the
 * groups computed from current data. A class is refused when it is gone, is no longer a
 * duplicate, now has students, or is the copy that must be kept.
 */
export function planDuplicateDrop<T extends DuplicateCandidate>(
  groups: DuplicateGroup<T>[],
  requestedIds: string[],
  activeIds: Set<string>,
): { drop: string[]; refused: DropRefusal[] } {
  const byId = new Map<string, DuplicateMember<T>>();
  for (const g of groups) for (const m of g.members) byId.set(m.id, m);
  const drop: string[] = [];
  const refused: DropRefusal[] = [];
  for (const id of [...new Set(requestedIds)]) {
    const m = byId.get(id);
    if (!activeIds.has(id)) refused.push({ id, reason: "Already deleted or not found" });
    else if (!m) refused.push({ id, reason: "No longer a duplicate" });
    else if (m.enrolled > 0)
      refused.push({
        id,
        reason: `Now has ${m.enrolled} student${m.enrolled === 1 ? "" : "s"}`,
      });
    else if (m.status === "keep")
      refused.push({ id, reason: "Kept as the last copy in its group" });
    else drop.push(id);
  }
  return { drop, refused };
}
