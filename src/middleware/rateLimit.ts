import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../core/errors.js";
import { asyncHandler } from "../core/http.js";
import type { RateLimitStore } from "../db/repositories/rateLimit.repository.js";

export interface RateLimitOptions {
  store: RateLimitStore;
  /** Maximum tokens in the bucket (the burst). Defaults to 60. */
  capacity?: number;
  /** Tokens added each second. Defaults to 1. */
  refillPerSecond?: number;
}

const DEFAULT_CAPACITY = 60;
const DEFAULT_REFILL_PER_SECOND = 1;

/**
 * Token-bucket abuse guard (README §4). Sets `RateLimit-*` headers on every
 * response and returns a `RATE_LIMITED` envelope (with `Retry-After`) when the
 * bucket is empty. Must run after `authenticate`.
 */
export function rateLimit(bucket: string, options: RateLimitOptions): RequestHandler {
  const { store } = options;
  const capacity = options.capacity ?? DEFAULT_CAPACITY;
  const refillPerSecond = options.refillPerSecond ?? DEFAULT_REFILL_PER_SECOND;

  return asyncHandler<Request, Response>(async (req, res, next) => {
    const user = req.user;

    if (user === undefined) {
      next(new AppError("UNAUTHENTICATED"));
      return;
    }

    const decision = await store.consume({
      userId: user.id,
      bucket,
      capacity,
      refillPerSecond,
    });

    res.setHeader("RateLimit-Limit", String(decision.limit));
    res.setHeader("RateLimit-Remaining", String(decision.remaining));
    res.setHeader("RateLimit-Reset", String(decision.resetSeconds));

    if (!decision.allowed) {
      if (decision.retryAfterSeconds > 0) {
        res.setHeader("Retry-After", String(decision.retryAfterSeconds));
      }

      next(
        new AppError("RATE_LIMITED", {
          details: { bucket, retryAfterSeconds: decision.retryAfterSeconds },
        }),
      );
      return;
    }

    next();
  });
}
