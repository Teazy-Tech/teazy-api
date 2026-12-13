import { Router, type RequestHandler } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { AppError } from "../../core/errors.js";
import { createUsageController } from "./usage.controller.js";
import { createUsageRouter } from "./usage.routes.js";
import type { UsageService } from "./usage.service.js";

const usage = {
  plan: "free" as const,
  features: {
    periodStart: "2026-12-01",
    resetsAt: "2027-01-01T00:00:00.000Z",
    lesson: { used: 1, limit: 10, remaining: 9 },
    quiz: { used: 0, limit: 10, remaining: 10 },
    worksheet: { used: 0, limit: 2, remaining: 2 },
    slides: { used: 0, limit: 2, remaining: 2 },
    video: { used: 0, limit: 1, remaining: 1, credits: 0 },
  },
  assessment: {
    periodStart: "2026-12-01",
    resetsAt: "2027-01-01T00:00:00.000Z",
    used: 0,
    limit: 2,
    remaining: 2,
    packRemaining: 0,
  },
};

const asUser: RequestHandler = (req, _res, next) => {
  req.user = { id: "user-1", claims: {} };
  next();
};
const noUser: RequestHandler = (_req, _res, next) => next(new AppError("UNAUTHENTICATED"));

function buildApp(service: UsageService, authenticate: RequestHandler = asUser) {
  const router = Router();
  router.use(
    "/usage",
    createUsageRouter({ controller: createUsageController(service), authenticate }),
  );
  return createApp({ apiRouter: router });
}

describe("usage routes", () => {
  it("returns the signed-in user's usage for the token's user id", async () => {
    const service: UsageService = { getUsage: vi.fn(async () => usage) };
    const res = await request(buildApp(service)).get("/api/v1/usage");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: usage });
    expect(service.getUsage).toHaveBeenCalledWith("user-1");
  });

  it("rejects a request with no token and never reads usage", async () => {
    const service: UsageService = { getUsage: vi.fn(async () => usage) };
    const res = await request(buildApp(service, noUser)).get("/api/v1/usage");

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(service.getUsage).not.toHaveBeenCalled();
  });
});
