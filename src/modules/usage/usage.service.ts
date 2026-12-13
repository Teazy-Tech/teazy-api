import type { Usage } from "./usage.schemas.js";
import type { UsageRepository } from "./usage.repository.js";

type Plan = Usage["plan"];

/** Monthly allowances by plan; `null` is unlimited (legacy `feature_limit` used -1). */
const FEATURE_LIMITS: Record<
  Plan,
  Record<"lesson" | "quiz" | "worksheet" | "slides" | "video", number | null>
> = {
  free: { lesson: 10, quiz: 10, worksheet: 2, slides: 2, video: 1 },
  standard: { lesson: null, quiz: null, worksheet: null, slides: null, video: 20 },
  pro: { lesson: null, quiz: null, worksheet: null, slides: null, video: 20 },
};
const ASSESSMENT_LIMITS: Record<Plan, number> = { free: 2, standard: 40, pro: 1000 };
const DAY_MS = 86_400_000;

export interface UsageService {
  getUsage(userId: string): Promise<Usage>;
}

const isoDate = (date: Date) => date.toISOString().slice(0, 10);
const monthStart = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
const nextMonthStart = (now: Date) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

function allowance(used: number, limit: number | null) {
  return { used, limit, remaining: limit === null ? null : Math.max(limit - used, 0) };
}

/**
 * Same numbers as the legacy RPCs (`get_feature_usage`, `get_my_assessment_quota`).
 * A subscription counts only while it is `active` and not past its period end;
 * legacy `pro_monthly` is reported as `pro`. Generation allowances reset on the
 * first of the month (UTC). Assessment Pro's period is the 30 days before the
 * subscription's period end; every other plan uses the calendar month.
 */
export function createUsageService({
  repository,
  now = () => new Date(),
}: {
  repository: UsageRepository;
  now?: () => Date;
}): UsageService {
  return {
    async getUsage(userId) {
      const at = now();
      const found = await repository.findSubscription(userId);
      const current =
        found?.status === "active" &&
        (found.currentPeriodEnd === null || found.currentPeriodEnd > at)
          ? found
          : undefined;
      const periodEnd = current?.currentPeriodEnd ?? null;
      const rawPlan = current?.plan ?? "free";
      const plan: Plan =
        rawPlan === "pro" || rawPlan === "pro_monthly"
          ? "pro"
          : rawPlan === "standard"
            ? "standard"
            : "free";

      const periodStart = isoDate(monthStart(at));
      const limits = FEATURE_LIMITS[plan];
      const [counts, credits, assessmentPack] = await Promise.all([
        repository.featureCounts(userId, periodStart),
        repository.videoCredits(userId),
        repository.assessmentCredits(userId),
      ]);
      const used = (kind: string) => counts.get(kind) ?? 0;

      const anchoredEnd = plan === "pro" ? periodEnd : null;
      const assessmentStart =
        anchoredEnd === null ? periodStart : isoDate(new Date(anchoredEnd.getTime() - 30 * DAY_MS));
      const assessmentResets = anchoredEnd ?? nextMonthStart(at);
      const assessmentUsed =
        plan === "free"
          ? ((await repository.featureCounts(userId, assessmentStart)).get("writing") ?? 0)
          : await repository.assessmentUploads(userId, assessmentStart);
      const assessmentLimit = ASSESSMENT_LIMITS[plan];

      return {
        plan,
        features: {
          periodStart,
          resetsAt: nextMonthStart(at).toISOString(),
          lesson: allowance(used("lesson"), limits.lesson),
          quiz: allowance(used("quiz"), limits.quiz),
          worksheet: allowance(used("worksheet"), limits.worksheet),
          slides: allowance(used("slides"), limits.slides),
          video: { ...allowance(used("video"), limits.video), credits },
        },
        assessment: {
          periodStart: assessmentStart,
          resetsAt: assessmentResets.toISOString(),
          used: assessmentUsed,
          limit: assessmentLimit,
          remaining: Math.max(assessmentLimit - assessmentUsed, 0),
          packRemaining: assessmentPack,
        },
      };
    },
  };
}
