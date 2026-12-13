import type { GenerationKind, GenerationQuota } from "../lessons/index.js";
import { FEATURE_LIMITS, monthStartIso, planAt } from "./usage.plans.js";
import type { QuotaStore, UsageRepository } from "./usage.repository.js";

/** Longer than a streamed lesson or a batch of pictures; an abandoned reservation frees itself after this. */
const RESERVATION_TTL_SECONDS = 900;

const nothingToSettle = { commit: async () => undefined, release: async () => undefined };

/**
 * The monthly generation allowance the lessons, quizzes and resources modules
 * take (README §3: reserve, then commit or release). The limit comes from the
 * teacher's plan, the same rules `GET /usage` shows, so what is enforced is
 * what is displayed. Paid plans are unlimited: like the legacy
 * `consume_feature_usage`, their uses are not counted, so a teacher who
 * downgrades starts the month with the full Free allowance.
 */
export function createGenerationQuota({
  store,
  repository,
  now = () => new Date(),
}: {
  store: QuotaStore;
  repository: Pick<UsageRepository, "findSubscription">;
  now?: () => Date;
}): GenerationQuota {
  return {
    async reserve(userId, kind: GenerationKind) {
      const at = now();
      const { plan } = planAt(await repository.findSubscription(userId), at);
      const limit = FEATURE_LIMITS[plan][kind];
      if (limit === null) return nothingToSettle;

      const result = await store.reserve({
        userId,
        kind,
        periodStart: monthStartIso(at),
        limit,
        ttlSeconds: RESERVATION_TTL_SECONDS,
      });
      if (!result.reserved) return null;

      const { reservation } = result;
      return {
        commit: () => store.commit(reservation),
        release: () => store.release(reservation),
      };
    },
  };
}
