import { Router, type RequestHandler } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { AppError } from "../../core/errors.js";
import { createJobsController } from "./jobs.controller.js";
import { createJobsRouter } from "./jobs.routes.js";
import type { JobsService } from "./jobs.service.js";
import type { JobView } from "./jobs.types.js";

const jobId = "11111111-1111-4111-8111-111111111111";

const job: JobView = {
  id: jobId,
  queue: "test",
  state: "failed",
  retries: 3,
  retryLimit: 3,
  reason: "boom",
  deadLettered: true,
  createdAt: "2026-12-01T00:00:00.000Z",
  startedAt: "2026-12-01T00:00:01.000Z",
  completedAt: "2026-12-01T00:00:20.000Z",
};

const asUser: RequestHandler = (req, _res, next) => {
  req.user = { id: "user-1", claims: {} };
  next();
};

const noUser: RequestHandler = (_req, _res, next) => {
  next(new AppError("UNAUTHENTICATED"));
};

function fakeService(overrides: Partial<JobsService> = {}): JobsService {
  return {
    getJob: vi.fn(async () => job),
    ...overrides,
  };
}

function buildApp(service: JobsService, authenticate: RequestHandler = asUser) {
  const controller = createJobsController(service);
  const router = Router();
  router.use("/jobs", createJobsRouter({ controller, authenticate }));

  return createApp({ apiRouter: router });
}

describe("jobs routes", () => {
  it("returns the job for the signed-in owner", async () => {
    const service = fakeService();
    const res = await request(buildApp(service)).get(`/api/v1/jobs/${jobId}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: job });
    expect(service.getJob).toHaveBeenCalledWith("user-1", jobId);
  });

  it("returns 404 when the service does not find an owned job", async () => {
    const service = fakeService({
      getJob: vi.fn(async () => {
        throw new AppError("NOT_FOUND", { message: "Job not found." });
      }),
    });

    const res = await request(buildApp(service)).get(`/api/v1/jobs/${jobId}`);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("returns 400 for a non-uuid job id without calling the service", async () => {
    const service = fakeService();
    const res = await request(buildApp(service)).get("/api/v1/jobs/not-a-uuid");

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(service.getJob).not.toHaveBeenCalled();
  });

  it("returns 401 without a token", async () => {
    const res = await request(buildApp(fakeService(), noUser)).get(`/api/v1/jobs/${jobId}`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });
});
