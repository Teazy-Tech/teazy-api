import { describe, expect, it, vi } from "vitest";
import { AppError } from "../../core/errors.js";
import type { JobsRepository } from "./jobs.repository.js";
import { createJobsService, extractFailureReason, ownerOf } from "./jobs.service.js";
import type { JobRecord } from "./jobs.types.js";

const jobId = "11111111-1111-4111-8111-111111111111";

function record(overrides: Partial<JobRecord> = {}): JobRecord {
  return {
    id: jobId,
    queue: "test",
    state: "active",
    retryCount: 1,
    retryLimit: 3,
    data: { userId: "user-1" },
    output: null,
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    startedAt: new Date("2026-12-01T00:00:01.000Z"),
    completedAt: null,
    deadLettered: false,
    ...overrides,
  };
}

function repository(job: JobRecord | undefined): JobsRepository {
  return { findById: vi.fn(async () => job) };
}

describe("jobs service", () => {
  it("returns the job for its owner", async () => {
    const service = createJobsService(repository(record()));

    await expect(service.getJob("user-1", jobId)).resolves.toEqual({
      id: jobId,
      queue: "test",
      state: "active",
      retries: 1,
      retryLimit: 3,
      reason: null,
      deadLettered: false,
      createdAt: "2026-12-01T00:00:00.000Z",
      startedAt: "2026-12-01T00:00:01.000Z",
      completedAt: null,
    });
  });

  it("hides jobs owned by another user", async () => {
    const service = createJobsService(repository(record()));

    await expect(service.getJob("user-2", jobId)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("returns NOT_FOUND when the job does not exist", async () => {
    const service = createJobsService(repository(undefined));

    await expect(service.getJob("user-1", jobId)).rejects.toBeInstanceOf(AppError);
  });

  it("surfaces the failure reason of a dead-lettered job", async () => {
    const service = createJobsService(
      repository(
        record({
          state: "failed",
          retryCount: 3,
          output: { message: "boom" },
          deadLettered: true,
        }),
      ),
    );

    await expect(service.getJob("user-1", jobId)).resolves.toMatchObject({
      state: "failed",
      retries: 3,
      reason: "boom",
      deadLettered: true,
    });
  });
});

describe("job helpers", () => {
  it("reads the owner from the job payload only", () => {
    expect(ownerOf(record())).toBe("user-1");
    expect(ownerOf(record({ data: null }))).toBeUndefined();
    expect(ownerOf(record({ data: { userId: 42 } }))).toBeUndefined();
  });

  it("extracts a reason from pg-boss output shapes", () => {
    expect(extractFailureReason({ message: "boom" })).toBe("boom");
    expect(extractFailureReason({ reason: "why" })).toBe("why");
    expect(extractFailureReason("plain")).toBe("plain");
    expect(extractFailureReason({ stack: "..." })).toBeNull();
    expect(extractFailureReason(null)).toBeNull();
  });
});
