import { AppError } from "../../core/errors.js";
import type { JobsRepository } from "./jobs.repository.js";
import type { JobRecord, JobView } from "./jobs.types.js";

export interface JobsService {
  getJob(userId: string, jobId: string): Promise<JobView>;
}

/** Business rules for job polling: only the job's owner may see it. */
export function createJobsService(repository: JobsRepository): JobsService {
  return {
    async getJob(userId, jobId) {
      const job = await repository.findById(jobId);

      if (job === undefined || ownerOf(job) !== userId) {
        throw new AppError("NOT_FOUND", { message: "Job not found." });
      }

      return toJobView(job);
    },
  };
}

/**
 * Job payloads carry the owning `userId` (never read from the request). Jobs
 * without an owner are invisible through the API.
 */
export function ownerOf(job: JobRecord): string | undefined {
  if (typeof job.data !== "object" || job.data === null) {
    return undefined;
  }

  const userId = (job.data as { userId?: unknown }).userId;
  return typeof userId === "string" ? userId : undefined;
}

/** pg-boss stores handler throws as serialized errors, so the reason is `message` or `reason`. */
export function extractFailureReason(output: unknown): string | null {
  if (output === null || output === undefined) {
    return null;
  }

  if (typeof output === "string") {
    return output;
  }

  if (typeof output === "object") {
    const record = output as Record<string, unknown>;

    if (typeof record.reason === "string") {
      return record.reason;
    }

    if (typeof record.message === "string") {
      return record.message;
    }
  }

  return null;
}

function toJobView(job: JobRecord): JobView {
  return {
    id: job.id,
    queue: job.queue,
    state: job.state,
    retries: job.retryCount,
    retryLimit: job.retryLimit,
    reason: extractFailureReason(job.output),
    deadLettered: job.deadLettered,
    createdAt: job.createdAt.toISOString(),
    startedAt: job.startedAt?.toISOString() ?? null,
    completedAt: job.completedAt?.toISOString() ?? null,
  };
}
