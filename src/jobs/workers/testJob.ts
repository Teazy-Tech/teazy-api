import type { Job } from "pg-boss";
import type { Logger } from "../../core/logger.js";
import { TEST_QUEUE, type JobQueue } from "../queue.js";

export interface TestJobData {
  userId?: string;
  fail?: boolean;
  reason?: string;
}

/**
 * Handler for the API-12 test queue. A payload with `fail: true` throws so the
 * queue's retry/backoff/dead-letter policy can be verified; otherwise it is a
 * no-op success. Real workers (videos, batches) replace this shape.
 */
export function createTestJobHandler(logger?: Logger) {
  return async (jobs: Job<TestJobData>[]): Promise<void> => {
    for (const job of jobs) {
      if (job.data?.fail === true) {
        const reason = job.data.reason ?? "test job failed";
        logger?.warn(
          { jobId: job.id, retryCount: job.retryCount, reason },
          "test job attempt failed",
        );
        throw new Error(reason);
      }

      logger?.info({ jobId: job.id }, "test job completed");
    }
  };
}

export async function registerTestWorker(queue: JobQueue, logger?: Logger): Promise<void> {
  await queue.work(TEST_QUEUE, createTestJobHandler(logger), { pollingIntervalSeconds: 0.5 });
}
