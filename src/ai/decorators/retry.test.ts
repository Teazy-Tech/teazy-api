import { describe, expect, it } from "vitest";
import { AiError } from "../errors.js";
import { isRetryableError, jitterDelayMs, withJitteredRetry, type RetryPolicy } from "./retry.js";

const instant: RetryPolicy = {
  extraAttempts: 1,
  baseDelayMs: 20,
  sleep: async () => undefined,
  random: () => 0.5,
};

describe("jittered retry", () => {
  it("retries a rate-limit once, then succeeds", async () => {
    let n = 0;
    const result = await withJitteredRetry(async () => {
      n += 1;
      if (n === 1) throw new AiError("RATE_LIMITED", "busy", { status: 429 });
      return "ok";
    }, instant);
    expect(result).toBe("ok");
    expect(n).toBe(2);
  });

  it("does not retry auth or abort errors", async () => {
    let n = 0;
    await expect(
      withJitteredRetry(async () => {
        n += 1;
        throw new AiError("AUTH_FAILED", "bad key", { status: 401 });
      }, instant),
    ).rejects.toMatchObject({ code: "AUTH_FAILED" });
    expect(n).toBe(1);

    n = 0;
    await expect(
      withJitteredRetry(async () => {
        n += 1;
        throw new AiError("ABORTED", "cancelled");
      }, instant),
    ).rejects.toMatchObject({ code: "ABORTED" });
    expect(n).toBe(1);
  });

  it("gives up after the extra attempt", async () => {
    let n = 0;
    await expect(
      withJitteredRetry(async () => {
        n += 1;
        throw new AiError("UNAVAILABLE", "down", { status: 503 });
      }, instant),
    ).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect(n).toBe(2);
  });

  it("uses full jitter around the base delay", () => {
    expect(jitterDelayMs({ extraAttempts: 1, baseDelayMs: 100, random: () => 0 })).toBe(50);
    expect(jitterDelayMs({ extraAttempts: 1, baseDelayMs: 100, random: () => 1 })).toBe(150);
  });

  it("treats only rate limits and unavailability as retryable", () => {
    expect(isRetryableError(new AiError("RATE_LIMITED", "x"))).toBe(true);
    expect(isRetryableError(new AiError("UNAVAILABLE", "x"))).toBe(true);
    expect(isRetryableError(new AiError("TIMEOUT", "x"))).toBe(false);
    expect(isRetryableError(new Error("nope"))).toBe(false);
  });
});
