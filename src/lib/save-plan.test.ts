import { describe, expect, test } from "bun:test";
import {
  ALL_SAVED,
  NOTHING_TO_SAVE,
  RECORDINGS_SAVE_FROM_RECORDER,
  planSave,
  type SaveState,
} from "./save-plan";

const base: SaveState = {
  tab: "type",
  typedUnsaved: false,
  typedHasText: false,
  inkUnsaved: false,
  inkHasContent: false,
};

describe("planSave", () => {
  test("Handwrite tab with only ink saves the handwriting", () => {
    const p = planSave({ ...base, tab: "write", inkUnsaved: true, inkHasContent: true });
    expect(p).toEqual({ typed: false, ink: true, disabled: false, reason: null });
  });

  test("Handwrite tab saves both ink and changed typed notes", () => {
    const p = planSave({
      ...base,
      tab: "write",
      inkUnsaved: true,
      inkHasContent: true,
      typedUnsaved: true,
      typedHasText: true,
    });
    expect(p.typed).toBe(true);
    expect(p.ink).toBe(true);
  });

  test("Handwrite tab with only changed typed notes saves the typed notes", () => {
    const p = planSave({ ...base, tab: "write", typedUnsaved: true, typedHasText: true });
    expect(p).toEqual({ typed: true, ink: false, disabled: false, reason: null });
  });

  test("Type tab saves typed notes only, never ink", () => {
    const p = planSave({
      ...base,
      typedUnsaved: true,
      typedHasText: true,
      inkUnsaved: true,
      inkHasContent: true,
    });
    expect(p).toEqual({ typed: true, ink: false, disabled: false, reason: null });
  });

  test("Type tab with unsaved ink but no typed changes is disabled (all saved)", () => {
    const p = planSave({ ...base, typedHasText: true, inkUnsaved: true, inkHasContent: true });
    expect(p.disabled).toBe(true);
    expect(p.reason).toBe(ALL_SAVED);
  });

  test("nothing written anywhere explains what to do", () => {
    for (const tab of ["type", "write"] as const) {
      const p = planSave({ ...base, tab });
      expect(p.disabled).toBe(true);
      expect(p.reason).toBe(NOTHING_TO_SAVE);
    }
  });

  test("saved content is disabled with 'all saved', never 'nothing to save'", () => {
    const p = planSave({ ...base, tab: "write", inkHasContent: true });
    expect(p.disabled).toBe(true);
    expect(p.reason).toBe(ALL_SAVED);
  });

  test("Transcribe tab saves changed typed notes", () => {
    const p = planSave({ ...base, tab: "record", typedUnsaved: true, typedHasText: true });
    expect(p).toEqual({ typed: true, ink: false, disabled: false, reason: null });
  });

  test("Transcribe tab without typed changes points to the recorder", () => {
    const p = planSave({ ...base, tab: "record", inkUnsaved: true, inkHasContent: true });
    expect(p.disabled).toBe(true);
    expect(p.ink).toBe(false);
    expect(p.reason).toBe(RECORDINGS_SAVE_FROM_RECORDER);
  });

  test("the old error text is never produced", () => {
    const tabs = ["type", "write", "record"] as const;
    for (const tab of tabs)
      for (let m = 0; m < 16; m++) {
        const p = planSave({
          tab,
          typedUnsaved: !!(m & 1),
          typedHasText: !!(m & 2) || !!(m & 1),
          inkUnsaved: !!(m & 4),
          inkHasContent: !!(m & 8) || !!(m & 4),
        });
        expect(p.reason).not.toBe("Write something first.");
      }
  });
});
