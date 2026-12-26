import { describe, expect, it } from "vitest";
import { compareScript, summariseAgreement } from "./assessments.compare.js";

const ai = [
  { questionId: "1a", awarded: 3, max: 4 },
  { questionId: "1b", awarded: 2, max: 3 },
  { questionId: "2", awarded: 5, max: 10 },
];

describe("compareScript", () => {
  it("compares question by question and in total", () => {
    const result = compareScript(ai, {
      total: 9,
      perQuestion: [
        { questionId: "Q1a", awarded: 3 },
        { questionId: "1(b)", awarded: 2.5 },
        { questionId: "3", awarded: 1 },
      ],
    });
    expect(result.questions).toEqual([
      { questionId: "1a", ai: 3, human: 3, max: 4, difference: 0 },
      { questionId: "1b", ai: 2, human: 2.5, max: 3, difference: -0.5 },
      { questionId: "2", ai: 5, human: null, max: 10, difference: null },
      { questionId: "3", ai: null, human: 1, max: null, difference: null },
    ]);
    expect(result).toMatchObject({
      aiTotal: 10,
      humanTotal: 9,
      totalDifference: 1,
      exactQuestions: 1,
      comparedQuestions: 2,
    });
  });
});

describe("summariseAgreement", () => {
  it("summarises many scripts", () => {
    const a = compareScript(ai, {
      total: 10,
      perQuestion: [
        { questionId: "1a", awarded: 3 },
        { questionId: "1b", awarded: 2 },
        { questionId: "2", awarded: 5 },
      ],
    });
    const b = compareScript(ai, {
      total: 8,
      perQuestion: [
        { questionId: "1a", awarded: 2 },
        { questionId: "1b", awarded: 2 },
        { questionId: "2", awarded: 4 },
      ],
    });
    expect(summariseAgreement([a, b])).toEqual({
      scripts: 2,
      comparedQuestions: 6,
      exactRate: 0.667,
      withinToleranceRate: 0.667,
      tolerance: 0.5,
      meanAbsoluteQuestionError: 0.333,
      meanAbsoluteTotalError: 1,
      meanTotalBias: 1,
    });
  });

  it("returns zeros with nothing to compare", () => {
    expect(summariseAgreement([]).exactRate).toBe(0);
  });
});
