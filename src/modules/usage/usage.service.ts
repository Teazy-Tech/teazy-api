import { ASSESSMENT_LIMITS, FEATURE_LIMITS, monthStartIso, planAt } from "./usage.plans.js";
import type { Usage } from "./usage.schemas.js";
import type { UsageRepository } from "./usage.repository.js";

const DAY_MS = 86_400_000;

export interface UsageService {
  getUsage(userId: string): Promise<Usage>;
}

const isoDate = (date: Date) => date.toISOString().slice(0, 10);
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
      const { plan, periodEnd } = planAt(await repository.findSubscription(userId), at);
      const periodStart = monthStartIso(at);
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
      // Free scripts are counted with the other monthly features (`writing`);
      // paid plans count them in their own assessment period.
      const assessmentUsed =
        plan === "free"
          ? used("writing")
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
