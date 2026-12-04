import { isAiError, type AiErrorCode } from "../errors.js";

/**
 * One extra attempt with full jitter for transient provider failures (AI-03).
 * Schema retries in `generateStructured` are separate and stay at exactly one.
 */

export const RETRYABLE_CODES: readonly AiErrorCode[] = ["RATE_LIMITED", "UNAVAILABLE"];

export interface RetryPolicy {
  /** Extra tries after the first failure. 0 means do not retry. */
  extraAttempts: number;
  /** Mid-point of the delay. The actual wait is `baseDelayMs * (0.5 + random())`. */
  baseDelayMs: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  extraAttempts: 1,
  baseDelayMs: 50,
};

export function isRetryableError(err: unknown): boolean {
  return isAiError(err) && (RETRYABLE_CODES as readonly string[]).includes(err.code);
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function jitterDelayMs(policy: RetryPolicy): number {
  const random = policy.random ?? Math.random;
  return policy.baseDelayMs * (0.5 + random());
}

export async function withJitteredRetry<T>(
  run: () => Promise<T>,
  policy: RetryPolicy,
  retryable: (err: unknown) => boolean = isRetryableError,
): Promise<T> {
  const sleep = policy.sleep ?? defaultSleep;
  const attempts = policy.extraAttempts + 1;
  let last: unknown;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await run();
    } catch (err) {
      last = err;
      if (i >= attempts - 1 || !retryable(err)) throw err;
      await sleep(jitterDelayMs(policy));
    }
  }
  throw last;
}
