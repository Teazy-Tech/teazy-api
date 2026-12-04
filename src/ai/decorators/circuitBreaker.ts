/**
 * Per-model circuit breaker (AI-03). After enough failures, further calls skip
 * that model so traffic goes straight to the fallback. A success, or one
 * successful probe after the reset window, closes the circuit again.
 */

export type CircuitState = "closed" | "open" | "half-open";

export interface CircuitBreakerOptions {
  /** Consecutive failures before the circuit opens. */
  failureThreshold: number;
  /** How long the circuit stays open before a single probe is allowed. */
  resetMs: number;
  now?: () => number;
}

export interface CircuitBreaker {
  key(provider: string, model: string): string;
  state(key: string): CircuitState;
  /** False when the model should be skipped. */
  allow(key: string): boolean;
  recordSuccess(key: string): void;
  recordFailure(key: string): void;
}

interface Slot {
  failures: number;
  openedAt?: number;
  state: CircuitState;
}

export function createCircuitBreaker(options: CircuitBreakerOptions): CircuitBreaker {
  const slots = new Map<string, Slot>();
  const now = options.now ?? (() => Date.now());

  function slot(key: string): Slot {
    const existing = slots.get(key);
    if (existing) return existing;
    const created: Slot = { failures: 0, state: "closed" };
    slots.set(key, created);
    return created;
  }

  function refresh(key: string): Slot {
    const current = slot(key);
    if (current.state === "open" && current.openedAt !== undefined) {
      if (now() - current.openedAt >= options.resetMs) {
        current.state = "half-open";
      }
    }
    return current;
  }

  return {
    key(provider, model) {
      return `${provider}/${model}`;
    },
    state(key) {
      return refresh(key).state;
    },
    allow(key) {
      const current = refresh(key);
      return current.state !== "open";
    },
    recordSuccess(key) {
      slots.set(key, { failures: 0, state: "closed" });
    },
    recordFailure(key) {
      const current = refresh(key);
      if (current.state === "half-open") {
        current.failures = options.failureThreshold;
        current.state = "open";
        current.openedAt = now();
        return;
      }
      current.failures += 1;
      if (current.failures >= options.failureThreshold) {
        current.state = "open";
        current.openedAt = now();
      }
    },
  };
}
