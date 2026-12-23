import type { NotesTab } from "@/lib/save-plan";

/** What `/class/$classId?tab=…` can open: a notes tab, or the AI summary beside the notes. */
export const CLASS_TABS = ["type", "write", "record", "summary"] as const;
export type ClassTab = NotesTab | "summary";

export function parseClassTab(value: unknown): ClassTab | undefined {
  return CLASS_TABS.find((t) => t === value);
}
