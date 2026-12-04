import { describe, expect, it } from "vitest";
import { createCircuitBreaker } from "./circuitBreaker.js";

describe("circuit breaker", () => {
  it("stays closed until the failure threshold is reached", () => {
    const breaker = createCircuitBreaker({ failureThreshold: 2, resetMs: 1_000 });
    const key = breaker.key("gemini", "primary-model");

    expect(breaker.allow(key)).toBe(true);
    breaker.recordFailure(key);
    expect(breaker.allow(key)).toBe(true);
    expect(breaker.state(key)).toBe("closed");
    breaker.recordFailure(key);
    expect(breaker.allow(key)).toBe(false);
    expect(breaker.state(key)).toBe("open");
  });

  it("closes again after a success", () => {
    const breaker = createCircuitBreaker({ failureThreshold: 1, resetMs: 1_000 });
    const key = breaker.key("gemini", "primary-model");
    breaker.recordFailure(key);
    expect(breaker.allow(key)).toBe(false);
    breaker.recordSuccess(key);
    expect(breaker.allow(key)).toBe(true);
    expect(breaker.state(key)).toBe("closed");
  });

  it("allows one probe after the reset window, then re-opens on failure", () => {
    let t = 0;
    const breaker = createCircuitBreaker({
      failureThreshold: 1,
      resetMs: 100,
      now: () => t,
    });
    const key = breaker.key("openai", "fallback-model");
    breaker.recordFailure(key);
    expect(breaker.allow(key)).toBe(false);

    t = 100;
    expect(breaker.state(key)).toBe("half-open");
    expect(breaker.allow(key)).toBe(true);

    breaker.recordFailure(key);
    expect(breaker.allow(key)).toBe(false);
    expect(breaker.state(key)).toBe("open");
  });

  it("closes on a successful probe", () => {
    let t = 0;
    const breaker = createCircuitBreaker({
      failureThreshold: 1,
      resetMs: 50,
      now: () => t,
    });
    const key = breaker.key("gemini", "m");
    breaker.recordFailure(key);
    t = 50;
    breaker.recordSuccess(key);
    expect(breaker.state(key)).toBe("closed");
    expect(breaker.allow(key)).toBe(true);
  });
});
