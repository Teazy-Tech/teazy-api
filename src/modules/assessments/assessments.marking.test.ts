import { describe, expect, it } from "vitest";
import { checkMarking, normaliseQuestionId, type MarkingOutput } from "./assessments.marking.js";

const output = (overrides: Partial<MarkingOutput> = {}): MarkingOutput => ({
  overallScore: 7,
  maxScore: 10,
  percentage: 70,
  grade: "B",
  confidence: 90,
  manualReviewRecommended: false,
  summary: "Synthetic summary.",
  perQuestion: [
    { number: "Q1a", awarded: 3, max: 4 },
    { number: "1b", awarded: 4, max: 6 },
  ],
  ...overrides,
});

describe("normaliseQuestionId", () => {
  it.each(["Q1a", "1(a)", "1 a", "question 1a", "1a."])("reads %j as 1a", (value) => {
    expect(normaliseQuestionId(value)).toBe("1a");
  });
});

describe("checkMarking", () => {
  it("passes consistent output with no flags", () => {
    expect(checkMarking(output())).toEqual({
      perQuestion: [
        { questionId: "1a", awarded: 3, max: 4 },
        { questionId: "1b", awarded: 4, max: 6 },
      ],
      total: 7,
      maxTotal: 10,
      percentage: 70,
      manualReviewRecommended: false,
      flags: [],
    });
  });

  it("recomputes a wrong total and recommends review", () => {
    const result = checkMarking(output({ overallScore: 8 }));
    expect(result.total).toBe(7);
    expect(result.manualReviewRecommended).toBe(true);
    expect(result.flags[0]).toMatchObject({ kind: "total_mismatch", question: null });
  });

  it("caps a mark over the question's maximum", () => {
    const result = checkMarking(
      output({ perQuestion: [{ number: "1", awarded: 5, max: 4 }], overallScore: 4 }),
    );
    expect(result.perQuestion[0]).toEqual({ questionId: "1", awarded: 4, max: 4 });
    expect(result.flags.map((f) => f.kind)).toEqual(["total_mismatch"]);
  });

  it("uses the marking scheme's allocation and flags questions with no mark", () => {
    const result = checkMarking(output(), { "1a": 5, "1b": 6, "2": 10 });
    expect(result.maxTotal).toBe(11);
    expect(result.flags.map((f) => [f.kind, f.question])).toEqual([
      ["allocation_mismatch", "Q1a"],
      ["allocation_mismatch", "2"],
    ]);
  });

  it("flags confidence under 75", () => {
    const result = checkMarking(output({ confidence: 60 }));
    expect(result.flags.map((f) => f.kind)).toEqual(["low_confidence"]);
    expect(result.manualReviewRecommended).toBe(true);
  });

  it("keeps the marker's own review recommendation", () => {
    expect(checkMarking(output({ manualReviewRecommended: true })).manualReviewRecommended).toBe(
      true,
    );
  });
});
