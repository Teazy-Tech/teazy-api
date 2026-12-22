import type { RequestHandler } from "express";
import type { Database } from "../db/client.js";
import { createIdempotencyStore } from "../db/repositories/idempotency.repository.js";
import { createRateLimitStore } from "../db/repositories/rateLimit.repository.js";
import { idempotency } from "./idempotency.js";
import { rateLimit } from "./rateLimit.js";

/** Requests that call a model: a burst of 10, then one every 6 seconds per user and bucket. */
export const GENERATION_RATE = { capacity: 10, refillPerSecond: 1 / 6 } as const;

/** Builds the middleware that runs after `authenticate` on routes that call a model. */
export type GenerationGuards = (bucket: string) => RequestHandler[];

/**
 * API-04 on the AI routes: a token bucket per user and route, then
 * `Idempotency-Key` replay. The key is optional, so clients that don't send
 * one still work; the web app sends one on every non-GET request. A streamed
 * response is not stored, so its key is released when the stream ends, but a
 * second request with the same key while the first is still running gets a
 * 409 instead of a second generation.
 */
export function createGenerationGuards(db: Database): GenerationGuards {
  const rateStore = createRateLimitStore(db);
  const idempotencyStore = createIdempotencyStore(db);
  const replay = idempotency({ store: idempotencyStore, required: false });
  return (bucket) => [rateLimit(bucket, { store: rateStore, ...GENERATION_RATE }), replay];
}
