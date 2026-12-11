import { Router } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { buildOpenApiDocument } from "../../openapi/document.js";
import { usageRouter } from "./index.js";
import { UsageResponseSchema } from "./usage.schemas.js";

const unlimited = { used: 14, limit: null, remaining: null };

describe("usage contract", () => {
  it("publishes GET /usage behind bearer auth", () => {
    const operation = buildOpenApiDocument().paths?.["/usage"]?.get;
    expect(operation?.operationId).toBe("getUsage");
    expect(operation?.security).toEqual([{ bearerAuth: [] }]);
    expect(Object.keys(operation?.responses ?? {})).toEqual(["200", "401"]);
  });

  it("accepts a paid plan with unlimited features as null limits", () => {
    const body = {
      data: {
        plan: "standard",
        features: {
          periodStart: "2026-12-01",
          resetsAt: "2027-01-01T00:00:00.000Z",
          lesson: unlimited,
          quiz: unlimited,
          worksheet: unlimited,
          slides: unlimited,
          video: { used: 3, limit: 20, remaining: 17, credits: 5 },
        },
        assessment: {
          periodStart: "2026-12-01",
          resetsAt: "2027-01-01T00:00:00.000Z",
          used: 12,
          limit: 40,
          remaining: 28,
          packRemaining: 0,
        },
      },
    };
    expect(UsageResponseSchema.safeParse(body).success).toBe(true);
  });

  it("rejects the legacy -1 sentinel for unlimited", () => {
    const parsed = UsageResponseSchema.shape.data.shape.features.shape.lesson.safeParse({
      used: 0,
      limit: -1,
      remaining: -1,
    });
    expect(parsed.success).toBe(false);
  });
});

describe("GET /api/v1/usage", () => {
  it("requires a bearer token", async () => {
    const router = Router();
    router.use("/usage", usageRouter);
    const res = await request(createApp({ apiRouter: router })).get("/api/v1/usage");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });
});
