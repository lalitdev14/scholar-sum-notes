import { describe, expect, test } from "bun:test";
import { homeGreeting } from "./greetings";

describe("homeGreeting", () => {
  test("by day it follows the clock", () => {
    expect([0, 11, 12, 16, 17, 23].map((h) => homeGreeting(false, h))).toEqual([
      "Good morning",
      "Good morning",
      "Good afternoon",
      "Good afternoon",
      "Good evening",
      "Good evening",
    ]);
  });
  test("with the night picture it is always the evening", () => {
    expect(homeGreeting(true, 9)).toBe("Good evening");
  });
});
