import { sql } from "drizzle-orm";
import type { Database } from "../client.js";

/** The kinds `monthly_feature_usage` accepts (its CHECK constraint). */
export type QuotaKind = "lesson" | "quiz" | "worksheet" | "slides" | "video" | "writing";

export interface QuotaReservation {
  id: string;
  userId: string;
  kind: QuotaKind;
  periodStart: string;
}

export interface QuotaReserveInput {
  userId: string;
  kind: QuotaKind;
  /** First day of the quota period, `YYYY-MM-DD`. */
  periodStart: string;
  /** Maximum committed + reserved uses for the period. */
  limit: number;
  /** How long an uncommitted reservation blocks quota before it expires. */
  ttlSeconds: number;
}

export type QuotaReserveResult =
  | { reserved: true; reservation: QuotaReservation }
  | { reserved: false; used: number; reservedCount: number; limit: number };

/**
 * Reserve → commit/release quota (README §3, §4). Reserving is serialised per
 * `(user, kind, period)` with a transaction-scoped advisory lock, so parallel
 * requests can never push `used + reserved` past `limit`.
 */
export interface QuotaStore {
  reserve(input: QuotaReserveInput): Promise<QuotaReserveResult>;
  commit(reservation: QuotaReservation): Promise<void>;
  release(reservation: QuotaReservation): Promise<void>;
}

type CountRow = { count: unknown };

export function createQuotaStore(db: Database): QuotaStore {
  return {
    async reserve(input) {
      return db.transaction(async (tx) => {
        const windowKey = `${input.userId}:${input.kind}:${input.periodStart}`;

        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${windowKey}))`);

        // Reservations left behind by a crashed request stop blocking quota.
        await tx.execute(sql`
          delete from "quota_reservations"
          where "user_id" = ${input.userId}
            and "kind" = ${input.kind}
            and "period_start" = ${input.periodStart}
            and "expires_at" < now()
        `);

        const usageRows = (await tx.execute(sql`
          select "count"
          from "monthly_feature_usage"
          where "user_id" = ${input.userId}
            and "kind" = ${input.kind}
            and "period_start" = ${input.periodStart}
        `)) as unknown as CountRow[];
        const used = Number(usageRows[0]?.count ?? 0);

        const reservedRows = (await tx.execute(sql`
          select count(*)::int as "count"
          from "quota_reservations"
          where "user_id" = ${input.userId}
            and "kind" = ${input.kind}
            and "period_start" = ${input.periodStart}
        `)) as unknown as CountRow[];
        const reserved = Number(reservedRows[0]?.count ?? 0);

        if (used + reserved >= input.limit) {
          return { reserved: false, used, reservedCount: reserved, limit: input.limit };
        }

        const inserted = (await tx.execute(sql`
          insert into "quota_reservations" ("user_id", "kind", "period_start", "expires_at")
          values (
            ${input.userId},
            ${input.kind},
            ${input.periodStart},
            now() + (${input.ttlSeconds} * interval '1 second')
          )
          returning "id", "user_id", "kind", "period_start"::text as "period_start"
        `)) as unknown as {
          id: unknown;
          user_id: unknown;
          kind: unknown;
          period_start: unknown;
        }[];

        const row = inserted[0];
        if (row === undefined) {
          throw new Error("quota reservation was not inserted");
        }

        return {
          reserved: true,
          reservation: {
            id: String(row.id),
            userId: String(row.user_id),
            kind: String(row.kind) as QuotaKind,
            periodStart: String(row.period_start),
          },
        };
      });
    },

    async commit(reservation) {
      await db.transaction(async (tx) => {
        const windowKey = `${reservation.userId}:${reservation.kind}:${reservation.periodStart}`;

        // Commits share the reserve lock so `used + reserved` is never read
        // across a half-applied commit.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${windowKey}))`);

        await tx.execute(sql`
          delete from "quota_reservations" where "id" = ${reservation.id}
        `);
        await tx.execute(sql`
          insert into "monthly_feature_usage" ("user_id", "kind", "period_start", "count")
          values (${reservation.userId}, ${reservation.kind}, ${reservation.periodStart}, 1)
          on conflict ("user_id", "kind", "period_start")
          do update set "count" = "monthly_feature_usage"."count" + 1, "updated_at" = now()
        `);
      });
    },

    async release(reservation) {
      await db.execute(sql`
        delete from "quota_reservations" where "id" = ${reservation.id}
      `);
    },
  };
}
