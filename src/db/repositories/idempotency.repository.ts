import { and, eq, lt, sql } from "drizzle-orm";
import type { Database } from "../client.js";
import { idempotencyKeys } from "../schema/index.js";

export interface IdempotencyBeginInput {
  userId: string;
  key: string;
  /** Hash of the method, path and body, used to reject key reuse. */
  requestHash: string;
}

export type IdempotencyBeginResult =
  | { outcome: "started"; id: string }
  | { outcome: "replay"; statusCode: number; body: unknown }
  | { outcome: "conflict" }
  | { outcome: "in_progress" };

export interface IdempotencyCompleteInput {
  id: string;
  statusCode: number;
  body: unknown;
}

/**
 * `idempotency_keys` persistence (README §3, §5). A key is unique per user, so
 * the first writer wins; a retry with the same request hash replays its stored
 * response, while a different hash is a `CONFLICT`.
 */
export interface IdempotencyStore {
  begin(input: IdempotencyBeginInput): Promise<IdempotencyBeginResult>;
  complete(input: IdempotencyCompleteInput): Promise<void>;
  abandon(id: string): Promise<void>;
}

/** An unfinished key older than this belongs to a request that died; a retry takes it over. */
const STALE_AFTER_SECONDS = 600;

export function createIdempotencyStore(db: Database): IdempotencyStore {
  return {
    async begin({ userId, key, requestHash }) {
      const inserted = await db
        .insert(idempotencyKeys)
        .values({ userId, key, requestHash })
        .onConflictDoNothing({ target: [idempotencyKeys.userId, idempotencyKeys.key] })
        .returning({ id: idempotencyKeys.id });

      const created = inserted[0];
      if (created !== undefined) {
        return { outcome: "started", id: created.id };
      }

      const existing = await db.query.idempotencyKeys.findFirst({
        where: and(eq(idempotencyKeys.userId, userId), eq(idempotencyKeys.key, key)),
      });

      // The row was removed between the insert and the read (abandoned retry).
      if (existing === undefined) {
        return { outcome: "in_progress" };
      }

      if (existing.requestHash !== requestHash) {
        return { outcome: "conflict" };
      }

      if (existing.status === "completed" && existing.statusCode !== null) {
        return { outcome: "replay", statusCode: existing.statusCode, body: existing.responseBody };
      }

      // A crashed request or a failed `complete` would otherwise block this key forever.
      const [takenOver] = await db
        .update(idempotencyKeys)
        .set({ createdAt: new Date() })
        .where(
          and(
            eq(idempotencyKeys.id, existing.id),
            eq(idempotencyKeys.status, "in_progress"),
            lt(
              idempotencyKeys.createdAt,
              sql`now() - ${STALE_AFTER_SECONDS} * interval '1 second'`,
            ),
          ),
        )
        .returning({ id: idempotencyKeys.id });
      if (takenOver !== undefined) {
        return { outcome: "started", id: takenOver.id };
      }

      return { outcome: "in_progress" };
    },

    async complete({ id, statusCode, body }) {
      await db
        .update(idempotencyKeys)
        .set({ status: "completed", statusCode, responseBody: body, completedAt: new Date() })
        .where(eq(idempotencyKeys.id, id));
    },

    async abandon(id) {
      await db
        .delete(idempotencyKeys)
        .where(and(eq(idempotencyKeys.id, id), eq(idempotencyKeys.status, "in_progress")));
    },
  };
}
