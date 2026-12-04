import { describe, expect, it } from "vitest";
import { AI_ROUTES } from "../routes.config.js";
import { MODEL_PRICES, estimateCostUsd, priceForModel } from "./prices.js";

describe("model prices", () => {
  it("has a price for every model in the routes table", () => {
    for (const route of Object.values(AI_ROUTES)) {
      expect(priceForModel(route.primary.model), route.primary.model).toBeDefined();
      expect(priceForModel(route.fallback.model), route.fallback.model).toBeDefined();
    }
  });

  it("estimates cost from token counts", () => {
    const cost = estimateCostUsd("gpt-6-astra", { inputTokens: 1_000_000, outputTokens: 500_000 });
    expect(cost).toBe(2.5 + 5);
  });

  it("returns zero for an unknown model", () => {
    expect(estimateCostUsd("unknown-model", { inputTokens: 10, outputTokens: 10 })).toBe(0);
    expect(MODEL_PRICES["gpt-6-astra"]).toBeDefined();
  });
});
