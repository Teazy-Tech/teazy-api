import { sql } from "drizzle-orm";
import type { Database } from "../client.js";

export interface RateLimitRequest {
  userId: string;
  /** Route bucket name, e.g. `generate`. */
  bucket: string;
  /** Maximum tokens the bucket can hold (the burst). */
  capacity: number;
  /** Tokens added per second. Zero means the bucket never refills. */
  refillPerSecond: number;
  /** Tokens this request costs. Defaults to 1. */
  cost?: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Seconds until the bucket is full again. */
  resetSeconds: number;
  /** Seconds until one token is available; 0 when the request is allowed. */
  retryAfterSeconds: number;
}

/**
 * Token bucket backed by Postgres (README §4). The row is locked for the
 * duration of the transaction so concurrent requests for the same user and
 * bucket are serialised; no burst can exceed `capacity`.
 */
export interface RateLimitStore {
  consume(request: RateLimitRequest): Promise<RateLimitDecision>;
}

type BucketRow = { tokens: unknown; elapsed: unknown };

export function createRateLimitStore(db: Database): RateLimitStore {
  return {
    async consume(request) {
      const cost = request.cost ?? 1;

      return db.transaction(async (tx) => {
        await tx.execute(sql`
          insert into "rate_limit_buckets" ("user_id", "bucket", "tokens", "updated_at")
          values (${request.userId}, ${request.bucket}, ${request.capacity}, now())
          on conflict ("user_id", "bucket") do nothing
        `);

        const rows = (await tx.execute(sql`
          select "tokens",
                 extract(epoch from (clock_timestamp() - "updated_at"))::double precision as "elapsed"
          from "rate_limit_buckets"
          where "user_id" = ${request.userId} and "bucket" = ${request.bucket}
          for update
        `)) as unknown as BucketRow[];

        const row = rows[0];
        if (row === undefined) {
          throw new Error("rate limit bucket disappeared mid-transaction");
        }

        const refilled = Math.min(
          request.capacity,
          Number(row.tokens) + Math.max(0, Number(row.elapsed)) * request.refillPerSecond,
        );
        const allowed = refilled >= cost;
        const tokens = allowed ? refilled - cost : refilled;

        await tx.execute(sql`
          update "rate_limit_buckets"
          set "tokens" = ${tokens}, "updated_at" = clock_timestamp()
          where "user_id" = ${request.userId} and "bucket" = ${request.bucket}
        `);

        const secondsToFull =
          request.refillPerSecond > 0
            ? (request.capacity - tokens) / request.refillPerSecond
            : Number.POSITIVE_INFINITY;
        const secondsToToken =
          request.refillPerSecond > 0
            ? Math.max(0, cost - tokens) / request.refillPerSecond
            : Number.POSITIVE_INFINITY;

        return {
          allowed,
          limit: request.capacity,
          remaining: Math.max(0, Math.floor(tokens)),
          resetSeconds: Number.isFinite(secondsToFull) ? Math.max(0, Math.ceil(secondsToFull)) : 0,
          retryAfterSeconds: allowed
            ? 0
            : Number.isFinite(secondsToToken)
              ? Math.max(1, Math.ceil(secondsToToken))
              : 0,
        };
      });
    },
  };
}
