import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { promptRouteFingerprint } from "./fingerprint.js";
import { compareToBaseline, runFixtureEval, summarise } from "./harness.js";
import { scoreChecks } from "./rubric.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

describe("eval harness", () => {
  it("scores fixture answers at a perfect structural rate", () => {
    const report = runFixtureEval(repoRoot);
    expect(report.evaluated).toBeGreaterThan(0);
    expect(report.passed).toBe(report.evaluated);
    expect(report.overallScore).toBe(1);
    expect(report.fingerprint).toBe(promptRouteFingerprint(repoRoot));
    expect(report.tasks.length).toBeGreaterThanOrEqual(11);
  });

  it("leaves qualitative checks unevaluated", () => {
    const checks = scoreChecks(
      "quiz",
      {
        id: "quiz-x",
        input: {},
        checks: [
          "valid JSON with exactly 8 multipleChoice and 2 shortAnswer items",
          "every answer is supported by the lesson text",
        ],
      },
      JSON.stringify({
        multipleChoice: Array.from({ length: 8 }, () => ({
          question: "Q",
          options: { A: "a", B: "b", C: "c", D: "d" },
          answer: "A",
        })),
        shortAnswer: [
          { question: "s1", answer: "a1" },
          { question: "s2", answer: "a2" },
        ],
      }),
    );
    expect(checks[0]).toMatchObject({ method: "structural", passed: true });
    expect(checks[1]).toMatchObject({ method: "unevaluated", passed: false });
  });

  it("fails the CI gate when the score drops or the fingerprint changes", () => {
    const baseline = summarise(runFixtureEval(repoRoot));
    const lower = {
      ...baseline,
      overallScore: baseline.overallScore - 0.1,
      passed: baseline.passed - 1,
    };
    expect(compareToBaseline(lower, baseline).ok).toBe(false);
    expect(compareToBaseline({ ...baseline, fingerprint: "changed" }, baseline).reasons[0]).toMatch(
      /Prompts or model routes changed/,
    );
    expect(compareToBaseline(baseline, baseline).ok).toBe(true);
  });
});
