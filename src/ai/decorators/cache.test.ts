import { describe, expect, it } from "vitest";
import type { GenerateRequest } from "../types.js";
import { buildCacheKey } from "./cache.js";

const request: GenerateRequest = {
  messages: [{ role: "user", content: "Synthetic lesson text about fractions." }],
};

describe("cache key", () => {
  it("is stable for the same request and changes with the prompt version", () => {
    const a = buildCacheKey({ task: "quiz", promptVersion: "v1", request });
    const b = buildCacheKey({ task: "quiz", promptVersion: "v1", request });
    const c = buildCacheKey({ task: "quiz", promptVersion: "v2", request });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[a-f0-9]{64}$/);
  });

  it("changes when the prompt text changes", () => {
    const other: GenerateRequest = {
      messages: [{ role: "user", content: "A different synthetic lesson." }],
    };
    expect(buildCacheKey({ task: "quiz", promptVersion: "v1", request })).not.toBe(
      buildCacheKey({ task: "quiz", promptVersion: "v1", request: other }),
    );
  });
});
