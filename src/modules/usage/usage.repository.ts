import { and, eq, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import {
  assessmentCredits,
  monthlyAssessmentUsage,
  monthlyFeatureUsage,
  subscriptions,
  videoCredits,
} from "../../db/schema/index.js";

// The reserve/commit/release store behind the monthly generation allowance (API-04).
// Re-exported so this module reaches the database only through its repository.
export {
  createQuotaStore,
  type QuotaReservation,
  type QuotaStore,
} from "../../db/repositories/quota.repository.js";

export type Subscription = typeof subscriptions.$inferSelect;
export type FeatureKind = "lesson" | "quiz" | "worksheet" | "slides" | "video" | "writing";

/**
 * Queries only (README §4): what the legacy `get_feature_usage` and
 * `get_my_assessment_quota` RPCs read. Every query filters by the `userId`
 * from the verified token.
 */
export function createUsageRepository(db: Database) {
  return {
    findSubscription(userId: string): Promise<Subscription | undefined> {
      return db.query.subscriptions.findFirst({ where: eq(subscriptions.userId, userId) });
    },

    /** Uses per feature in the calendar month starting `periodStart` (`YYYY-MM-DD`). */
    async featureCounts(userId: string, periodStart: string): Promise<Map<string, number>> {
      const rows = await db
        .select({
          kind: monthlyFeatureUsage.kind,
          count: sql<number>`coalesce(sum(${monthlyFeatureUsage.count}), 0)::int`,
        })
        .from(monthlyFeatureUsage)
        .where(
          and(
            eq(monthlyFeatureUsage.userId, userId),
            eq(monthlyFeatureUsage.periodStart, periodStart),
          ),
        )
        .groupBy(monthlyFeatureUsage.kind);

      return new Map(rows.map((row) => [row.kind, row.count]));
    },

    async videoCredits(userId: string): Promise<number> {
      const [row] = await db
        .select({ remaining: videoCredits.remaining })
        .from(videoCredits)
        .where(eq(videoCredits.userId, userId));
      return row?.remaining ?? 0;
    },

    async assessmentCredits(userId: string): Promise<number> {
      const [row] = await db
        .select({ remaining: assessmentCredits.remaining })
        .from(assessmentCredits)
        .where(eq(assessmentCredits.userId, userId));
      return row?.remaining ?? 0;
    },

    /** Scripts uploaded in a paid plan's assessment period. */
    async assessmentUploads(userId: string, periodStart: string): Promise<number> {
      const [row] = await db
        .select({ used: monthlyAssessmentUsage.uploadsUsed })
        .from(monthlyAssessmentUsage)
        .where(
          and(
            eq(monthlyAssessmentUsage.userId, userId),
            eq(monthlyAssessmentUsage.periodStart, periodStart),
          ),
        );
      return row?.used ?? 0;
    },
  };
}

export type UsageRepository = ReturnType<typeof createUsageRepository>;
