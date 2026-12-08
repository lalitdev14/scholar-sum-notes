import { describe, expect, test } from "bun:test";
import { codeDepartment, relativeAge, topicForClass, topicFromText } from "./news-topics";
import { TopicNewsInput } from "./news.schema";

describe("topicForClass", () => {
  test("finance, accounting and economics codes map to finance news", () => {
    for (const code of ["FINC-UB 2", "ACCT-UB 1", "ECON-UA 1", "FIN 300"]) {
      expect(topicForClass("Some class", code)).toEqual({
        label: "Finance",
        query: "stock market OR finance OR economy",
      });
    }
    expect(topicForClass("Foundations of Finance", "").label).toBe("Finance");
    expect(topicForClass("Intro to Microeconomics", null).label).toBe("Finance");
  });

  test("computer science / data codes and subjects map to tech news", () => {
    const tech = {
      label: "Technology",
      query: "technology OR artificial intelligence OR software",
    };
    expect(topicForClass("Fundamental algorithm", "CSCI-GA 1170")).toEqual(tech);
    expect(topicForClass("Design and Analysis of Algorithms", "CS-GY 6033")).toEqual(tech);
    expect(topicForClass("Intro to Data Science", "DS-GA 1001")).toEqual(tech);
    expect(topicForClass("Machine Learning", "")).toEqual(tech);
    expect(topicForClass("Fundamental algorithms", undefined)).toEqual(tech);
  });

  test("other mapped subjects", () => {
    expect(topicForClass("Calculus I", "MATH-UA 121")).toEqual({
      label: "Mathematics",
      query: "mathematics research",
    });
    expect(topicForClass("Intro to Psychology", "PSYCH-UA 1").label).toBe("Psychology");
    expect(topicForClass("Principles of Biology", "BIOL-UA 11").label).toBe("Biology");
    expect(topicForClass("Cognitive Neuroscience", "").label).toBe("Psychology");
  });

  test("code wins over subject words", () => {
    expect(topicForClass("Data and Markets", "CSCI-UA 1").label).toBe("Technology");
  });

  test("unknown subjects search for the subject name itself", () => {
    expect(topicForClass("  Renaissance   Art  ", "ARTH-UA 5")).toEqual({
      label: "Renaissance Art",
      query: "Renaissance Art",
    });
    expect(topicForClass("", "")).toEqual({ label: "Education", query: "education" });
  });

  test("codeDepartment", () => {
    expect(codeDepartment("CSCI-GA 1170")).toBe("CSCI");
    expect(codeDepartment("cs-gy 6033")).toBe("CS");
    expect(codeDepartment("")).toBe("");
    expect(codeDepartment(null)).toBe("");
  });
});

describe("topicFromText", () => {
  test("known labels use that topic's query; other text searches itself", () => {
    expect(topicFromText("finance")?.query).toBe("stock market OR finance OR economy");
    expect(topicFromText("Techn")?.label).toBe("Technology");
    expect(topicFromText("  climate   tech ")).toEqual({
      label: "climate tech",
      query: "climate tech",
    });
    expect(topicFromText("   ")).toBeNull();
    expect(topicFromText("x".repeat(200))?.query.length).toBe(60);
  });
});

describe("relativeAge", () => {
  const now = Date.parse("2026-12-06T17:30:00Z");
  test("minutes, hours, days", () => {
    expect(relativeAge("2026-12-06T17:29:45Z", now)).toBe("now");
    expect(relativeAge("2026-12-06T17:15:00Z", now)).toBe("15m");
    expect(relativeAge("2026-12-06T15:30:00Z", now)).toBe("2h");
    expect(relativeAge("2026-12-05T17:00:00Z", now)).toBe("1d");
    expect(relativeAge(new Date("2026-12-03T18:00:00Z"), now)).toBe("2d");
  });
  test("future and invalid dates", () => {
    expect(relativeAge("2026-12-06T18:00:00Z", now)).toBe("now");
    expect(relativeAge("garbage", now)).toBe("");
  });
});

describe("TopicNewsInput", () => {
  test("validates the query", () => {
    expect(TopicNewsInput.parse({ query: "  finance " })).toEqual({ query: "finance" });
    expect(() => TopicNewsInput.parse({ query: "" })).toThrow();
    expect(() => TopicNewsInput.parse({ query: "x".repeat(121) })).toThrow();
    expect(() => TopicNewsInput.parse({ query: "<script>" })).toThrow();
    expect(() => TopicNewsInput.parse({ query: "a\nb" })).toThrow();
    expect(() => TopicNewsInput.parse({})).toThrow();
  });
});
