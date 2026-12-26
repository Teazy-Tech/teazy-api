import { describe, expect, it } from "vitest";
import { projectCost, scriptCost, type PriceCall } from "./assessments.cost.js";

/** $1 per million input tokens and $2 per million output tokens, for every model. */
const price: PriceCall = (_model, usage) =>
  (usage.inputTokens * 1 + usage.outputTokens * 2) / 1_000_000;

describe("scriptCost", () => {
  it("adds up every call for a script", () => {
    const cost = scriptCost(
      [
        { model: "ocr", inputTokens: 1_000_000, outputTokens: 0 },
        { model: "second", inputTokens: 0, outputTokens: 500_000 },
        { model: "marker", inputTokens: 500_000, outputTokens: 250_000 },
      ],
      price,
    );
    expect(cost).toEqual({ calls: 3, usd: 3 });
  });
});

describe("projectCost", () => {
  it("projects the mean measured cost to a monthly volume", () => {
    expect(
      projectCost(
        [
          { calls: 3, usd: 0.02 },
          { calls: 3, usd: 0.04 },
        ],
        300,
        1500,
      ),
    ).toEqual({
      scripts: 300,
      meanUsdPerScript: 0.03,
      totalUsd: 9,
      totalNgn: 13500,
    });
  });

  it("gives no naira figure without a rate and no guess without measurements", () => {
    expect(projectCost([], 300)).toEqual({
      scripts: 300,
      meanUsdPerScript: 0,
      totalUsd: 0,
      totalNgn: null,
    });
  });
});
