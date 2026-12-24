import { describe, expect, test } from "bun:test";
import { campusScene } from "./campus-scene";

const at = (iso: string) => campusScene(new Date(iso));

describe("campusScene", () => {
  test("follows New York's clock, not the device's", () => {
    expect(at("2026-10-05T09:30:00Z")).toMatchObject({ hour: 5, day: "sunrise", night: "evening" });
    expect(at("2026-10-05T12:00:00Z").day).toBe("morning");
    expect(at("2026-10-05T16:00:00Z").day).toBe("afternoon");
    expect(at("2026-10-05T20:00:00Z").day).toBe("sunset");
    expect(at("2026-10-06T02:59:00Z").night).toBe("evening");
    expect(at("2026-10-06T03:00:00Z")).toMatchObject({ hour: 23, night: "midnight" });
    expect(at("2026-10-06T04:00:00Z")).toMatchObject({ hour: 0, night: "midnight" });
  });
  test("seasons and events", () => {
    const seen = (iso: string) => [at(iso).season, at(iso).event];
    expect(seen("2027-03-01T17:00:00Z")).toEqual(["spring", null]);
    expect(seen("2027-05-15T17:00:00Z")).toEqual(["spring", "graduation"]);
    expect(seen("2027-05-25T17:00:00Z")).toEqual(["spring", null]);
    expect(seen("2027-07-04T17:00:00Z")).toEqual(["summer", null]);
    expect(seen("2027-10-04T17:00:00Z")).toEqual(["autumn", null]);
    expect(seen("2026-12-24T17:00:00Z")).toEqual(["winter", "christmas"]);
    expect(seen("2027-01-02T17:00:00Z")).toEqual(["winter", null]);
    // Still New Year's Eve in New York.
    expect(seen("2027-01-01T03:00:00Z")).toEqual(["winter", "christmas"]);
  });
});
