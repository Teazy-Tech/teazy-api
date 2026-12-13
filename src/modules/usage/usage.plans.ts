import type { Subscription } from "./usage.repository.js";
import type { Usage } from "./usage.schemas.js";

export type Plan = Usage["plan"];
export type LimitedFeature = "lesson" | "quiz" | "worksheet" | "slides" | "video";

/**
 * Monthly allowances by plan, the one place they are written down. `null` is
 * unlimited (legacy `feature_limit` used -1). `GET /usage` shows these and the
 * generation quota enforces them.
 */
export const FEATURE_LIMITS: Record<Plan, Record<LimitedFeature, number | null>> = {
  free: { lesson: 10, quiz: 10, worksheet: 2, slides: 2, video: 1 },
  standard: { lesson: null, quiz: null, worksheet: null, slides: null, video: 20 },
  pro: { lesson: null, quiz: null, worksheet: null, slides: null, video: 20 },
};

/** Scripts a teacher can upload for marking per assessment period. */
export const ASSESSMENT_LIMITS: Record<Plan, number> = { free: 2, standard: 40, pro: 1000 };

/**
 * The plan a subscription gives at `at`. It counts only while `active` and not
 * past its period end; anything else, or an unknown plan name, is Free. Legacy
 * `pro_monthly` is Assessment Pro. `periodEnd` is when the paid period ends.
 */
export function planAt(
  subscription: Subscription | undefined,
  at: Date,
): { plan: Plan; periodEnd: Date | null } {
  const current =
    subscription?.status === "active" &&
    (subscription.currentPeriodEnd === null || subscription.currentPeriodEnd > at)
      ? subscription
      : undefined;
  const raw = current?.plan;
  const plan: Plan =
    raw === "pro" || raw === "pro_monthly" ? "pro" : raw === "standard" ? "standard" : "free";
  return { plan, periodEnd: current?.currentPeriodEnd ?? null };
}

/** First day of the calendar month containing `at`, in UTC, as `YYYY-MM-DD`. */
export function monthStartIso(at: Date): string {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1)).toISOString().slice(0, 10);
}
