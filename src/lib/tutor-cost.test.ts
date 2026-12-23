import { describe, expect, test } from "bun:test";
import {
  TUTOR_COST_DEFAULTS,
  answersLeft,
  answersLeftLabel,
  createBurstLimiter,
  envEnabled,
  envPositiveInt,
  estimateTokens,
  fitTutorHistory,
  globalBudgetDecision,
  historyChars,
  parseTutorCostConfig,
  parseTutorTrailer,
  tokenReservation,
  tokensToCharge,
  tutorTokenDecision,
  tutorTokenLimitMessage,
  tutorTrailer,
  TUTOR_TRAILER_MARK,
} from "@/lib/tutor-cost";
import { TUTOR_NOTES_MAX_CHARS, trimNotesExcerpt, type TutorMessage } from "@/lib/tutor";

const defaults = parseTutorCostConfig({});

describe("env parsing", () => {
  test("defaults when nothing is set", () => {
    expect(defaults).toEqual({
      enabled: true,
      maxOutputTokens: { simple: 450, standard: 800, deep: 1300 },
      historyMaxMessages: 8,
      historyMaxChars: 6000,
      historyAnswerMaxChars: 1500,
      notesMaxChars: 4000,
      dailyTokens: { free: 40_000, pro: 300_000, pro_plus: 900_000 },
      dailyMessages: { free: 20, pro: 200, pro_plus: 600 },
      minTokensLeft: 500,
      perMinute: 5,
      globalDailyTokens: null,
    });
  });

  test("valid overrides are used", () => {
    const c = parseTutorCostConfig({
      TUTOR_MAX_OUTPUT_TOKENS_SIMPLE: "300",
      TUTOR_MAX_OUTPUT_TOKENS_STANDARD: " 600 ",
      TUTOR_MAX_OUTPUT_TOKENS_DEEP: "1_000",
      TUTOR_HISTORY_MAX_MESSAGES: "4",
      TUTOR_HISTORY_MAX_CHARS: "3000",
      TUTOR_HISTORY_ANSWER_MAX_CHARS: "800",
      TUTOR_NOTES_MAX_CHARS: "2000",
      TUTOR_DAILY_TOKENS_FREE: "20,000",
      TUTOR_DAILY_TOKENS_PRO: "100000",
      TUTOR_MIN_TOKENS_LEFT: "250",
      TUTOR_PER_MINUTE: "3",
      TUTOR_GLOBAL_DAILY_TOKENS: "2000000",
      TUTOR_ENABLED: "true",
    });
    expect(c.maxOutputTokens).toEqual({ simple: 300, standard: 600, deep: 1000 });
    expect(c.historyMaxMessages).toBe(4);
    expect(c.historyMaxChars).toBe(3000);
    expect(c.historyAnswerMaxChars).toBe(800);
    expect(c.notesMaxChars).toBe(2000);
    expect(c.dailyTokens).toEqual({ free: 20_000, pro: 100_000, pro_plus: 900_000 });
    expect(c.minTokensLeft).toBe(250);
    expect(c.perMinute).toBe(3);
    expect(c.globalDailyTokens).toBe(2_000_000);
    expect(c.enabled).toBe(true);
  });

  test.each(["", "abc", "-5", "0", "1.5", "1e3", "NaN", "Infinity", "99999999999999999999"])(
    "invalid value %p falls back to the default",
    (raw) => {
      expect(envPositiveInt(raw, 42)).toBe(42);
      const c = parseTutorCostConfig({
        TUTOR_DAILY_TOKENS_FREE: raw,
        TUTOR_PER_MINUTE: raw,
        TUTOR_MAX_OUTPUT_TOKENS_DEEP: raw,
        TUTOR_GLOBAL_DAILY_TOKENS: raw,
      });
      expect(c.dailyTokens.free).toBe(40_000);
      expect(c.perMinute).toBe(5);
      expect(c.maxOutputTokens.deep).toBe(1300);
      expect(c.globalDailyTokens).toBeNull();
    },
  );

  test("history messages can't exceed what the server accepts (12)", () => {
    expect(parseTutorCostConfig({ TUTOR_HISTORY_MAX_MESSAGES: "50" }).historyMaxMessages).toBe(8);
    expect(parseTutorCostConfig({ TUTOR_HISTORY_MAX_MESSAGES: "12" }).historyMaxMessages).toBe(12);
  });

  test("kill switch", () => {
    for (const v of ["false", "FALSE", "0", "off", "no", " disabled "])
      expect(envEnabled(v)).toBe(false);
    for (const v of [undefined, "true", "1", "on", "yes", ""]) expect(envEnabled(v)).toBe(true);
    expect(parseTutorCostConfig({ TUTOR_ENABLED: "false" }).enabled).toBe(false);
  });
});

describe("input caps", () => {
  const long = (n: number, ch = "a") => ch.repeat(n);

  test("at most 8 messages, starting with a question", () => {
    const msgs: TutorMessage[] = Array.from({ length: 12 }, (_, i) => ({
      role: i % 2 ? "assistant" : "user",
      content: `m${i}`,
    }));
    const out = fitTutorHistory(msgs, defaults);
    expect(out.length).toBeLessThanOrEqual(8);
    expect(out[0]!.role).toBe("user");
    expect(out[out.length - 1]!.content).toBe("m11");
  });

  test("assistant answers trimmed to 1,500 characters, questions untouched", () => {
    const out = fitTutorHistory(
      [
        { role: "user", content: "q1" },
        { role: "assistant", content: long(12_000) },
        { role: "user", content: long(1999, "q") },
      ],
      defaults,
    );
    expect(out[1]!.content.length).toBeLessThanOrEqual(1500);
    expect(out[1]!.content.endsWith("…")).toBe(true);
    expect(out[2]!.content.length).toBe(1999);
  });

  test("total history ≤ 6,000 characters even when the client sends more", () => {
    const msgs: TutorMessage[] = [];
    for (let i = 0; i < 6; i++) {
      msgs.push({ role: "user", content: long(1900, "u") });
      msgs.push({ role: "assistant", content: long(12_000, "a") });
    }
    msgs.splice(-1, 1); // ends with a question
    const out = fitTutorHistory(msgs, defaults);
    expect(historyChars(out)).toBeLessThanOrEqual(6000);
    expect(out[0]!.role).toBe("user");
    expect(out[out.length - 1]!.role).toBe("user");
    expect(out.every((m) => m.role === "user" || m.content.length <= 1500)).toBe(true);
  });

  test("the latest question is always kept", () => {
    const out = fitTutorHistory([{ role: "user", content: long(2000) }], {
      historyMaxMessages: 8,
      historyMaxChars: 100,
      historyAnswerMaxChars: 1500,
    });
    expect(out).toEqual([{ role: "user", content: long(2000) }]);
  });

  test("env limits are applied", () => {
    const msgs: TutorMessage[] = Array.from({ length: 9 }, (_, i) => ({
      role: i % 2 ? "assistant" : "user",
      content: long(100),
    }));
    expect(
      fitTutorHistory(msgs, {
        historyMaxMessages: 3,
        historyMaxChars: 6000,
        historyAnswerMaxChars: 50,
      }),
    ).toHaveLength(3);
    const out = fitTutorHistory(msgs, {
      historyMaxMessages: 12,
      historyMaxChars: 250,
      historyAnswerMaxChars: 50,
    });
    expect(historyChars(out)).toBeLessThanOrEqual(250);
  });

  test("notes excerpt defaults to 4,000 characters", () => {
    expect(TUTOR_NOTES_MAX_CHARS).toBe(4000);
    expect(trimNotesExcerpt("word ".repeat(3000)).length).toBeLessThanOrEqual(4000);
    expect(trimNotesExcerpt("word ".repeat(3000), 1000).length).toBeLessThanOrEqual(1000);
  });
});

describe("token accounting", () => {
  test("estimate is ~4 characters per token", () => {
    expect(estimateTokens(0)).toBe(0);
    expect(estimateTokens(4)).toBe(1);
    expect(estimateTokens(5)).toBe(2);
    expect(estimateTokens(4000)).toBe(1000);
  });

  test("reported usage wins", () => {
    expect(
      tokensToCharge({
        usage: { inputTokens: 900, outputTokens: 300 },
        promptChars: 1,
        outputChars: 1,
      }),
    ).toBe(1200);
  });

  test("missing usage is estimated from characters", () => {
    expect(tokensToCharge({ usage: null, promptChars: 4000, outputChars: 2000 })).toBe(1500);
    expect(
      tokensToCharge({
        usage: { inputTokens: undefined, outputTokens: 10 },
        promptChars: 400,
        outputChars: 9999,
      }),
    ).toBe(110);
    expect(tokensToCharge({ usage: { inputTokens: NaN }, promptChars: 40, outputChars: 0 })).toBe(
      10,
    );
  });

  test("a stopped answer is charged the prompt + streamed text estimate", () => {
    // 3,000 prompt chars + 400 streamed chars, no usage reported because the stream was aborted.
    expect(tokensToCharge({ usage: undefined, promptChars: 3000, outputChars: 400 })).toBe(850);
  });

  test("reservation = prompt estimate + output cap", () => {
    expect(tokenReservation(4000, 800)).toBe(1800);
  });
});

describe("budget decisions", () => {
  test("per user: allowed while at least the minimum is left", () => {
    expect(tutorTokenDecision(defaults, "free", 0)).toEqual({
      allowed: true,
      limit: 40_000,
      used: 0,
      remaining: 40_000,
    });
    expect(tutorTokenDecision(defaults, "free", 39_500).allowed).toBe(true);
    expect(tutorTokenDecision(defaults, "free", 39_501).allowed).toBe(false);
    expect(tutorTokenDecision(defaults, "free", 50_000).remaining).toBe(0);
    expect(tutorTokenDecision(defaults, "pro", 100_000).allowed).toBe(true);
    expect(tutorTokenDecision(defaults, "pro", 299_600).allowed).toBe(false);
  });

  test("friendly limit messages", () => {
    expect(tutorTokenLimitMessage("free")).toContain("midnight (UTC)");
    expect(tutorTokenLimitMessage("pro")).toContain("midnight (UTC)");
    expect(tutorTokenLimitMessage("pro_plus")).toBe(tutorTokenLimitMessage("pro"));
    expect(tutorTokenDecision(defaults, "pro_plus", 899_400).allowed).toBe(true);
    expect(tutorTokenDecision(defaults, "pro_plus", 899_600).allowed).toBe(false);
  });

  test("site-wide budget", () => {
    expect(globalBudgetDecision(defaults, 10 ** 9)).toEqual({ allowed: true, remaining: null });
    const c = parseTutorCostConfig({ TUTOR_GLOBAL_DAILY_TOKENS: "10000" });
    expect(globalBudgetDecision(c, 0)).toEqual({ allowed: true, remaining: 10_000 });
    expect(globalBudgetDecision(c, 9600).allowed).toBe(false);
    expect(globalBudgetDecision(c, 12_000)).toEqual({ allowed: false, remaining: 0 });
  });

  test("answers left = the tighter of messages and tokens", () => {
    const base = { minTokensLeft: 500, tokensUsed: 0, messagesUsed: 0 };
    expect(answersLeft({ ...base, messagesRemaining: 20, tokensRemaining: 40_000 })).toBe(20);
    expect(answersLeft({ ...base, messagesRemaining: 20, tokensRemaining: 6000 })).toBe(3);
    // Average from today's own use: 10,000 tokens over 2 answers = 5,000 each.
    expect(
      answersLeft({
        minTokensLeft: 500,
        tokensUsed: 10_000,
        messagesUsed: 2,
        messagesRemaining: 18,
        tokensRemaining: 30_000,
      }),
    ).toBe(6);
    expect(answersLeft({ ...base, messagesRemaining: 20, tokensRemaining: 499 })).toBe(0);
    expect(answersLeft({ ...base, messagesRemaining: 20, tokensRemaining: 600 })).toBe(1);
    expect(answersLeft({ ...base, messagesRemaining: 0, tokensRemaining: 40_000 })).toBe(0);
    expect(answersLeftLabel(1)).toBe("1 answer left today");
    expect(answersLeftLabel(7)).toBe("7 answers left today");
  });

  test("defaults object is frozen-ish (shape)", () => {
    expect(TUTOR_COST_DEFAULTS.perMinute).toBe(5);
  });
});

describe("burst limiter", () => {
  test("5 per minute per user, sliding window", () => {
    const b = createBurstLimiter(60_000);
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i++) expect(b.take("u1", 5, t0 + i * 1000).allowed).toBe(true);
    const sixth = b.take("u1", 5, t0 + 5000);
    expect(sixth.allowed).toBe(false);
    expect(sixth.retryAfterMs).toBe(55_000);
    expect(b.take("u2", 5, t0 + 5000).allowed).toBe(true); // other users unaffected
    expect(b.take("u1", 5, t0 + 60_001).allowed).toBe(true); // first hit left the window
    expect(b.take("u1", 5, t0 + 60_002).allowed).toBe(false);
  });

  test("refused attempts don't extend the window", () => {
    const b = createBurstLimiter(60_000);
    for (let i = 0; i < 3; i++) b.take("u", 3, i);
    for (let i = 0; i < 10; i++) expect(b.take("u", 3, 100 + i).allowed).toBe(false);
    expect(b.take("u", 3, 60_001).allowed).toBe(true);
  });

  test("memory is bounded", () => {
    const b = createBurstLimiter(60_000, 100);
    for (let i = 0; i < 1000; i++) b.take(`u${i}`, 5, 0);
    // The oldest keys were dropped, so u0 starts fresh.
    for (let i = 0; i < 5; i++) expect(b.take("u0", 5, 1).allowed).toBe(true);
  });
});

describe("capped trailer", () => {
  test("round trip", () => {
    const t = tutorTrailer({ capped: true });
    expect(t.startsWith(TUTOR_TRAILER_MARK)).toBe(true);
    expect(parseTutorTrailer(t.slice(1))).toEqual({ capped: true });
    expect(parseTutorTrailer("not json")).toEqual({});
    expect(parseTutorTrailer('{"capped":"yes"}')).toEqual({ capped: false });
  });
});
