import { Router } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import type { RateLimitDecision, RateLimitStore } from "../db/repositories/rateLimit.repository.js";
import { authenticate } from "./authenticate.js";
import { rateLimit } from "./rateLimit.js";

const asUser = authenticate({ verify: async () => ({ id: "user-1", claims: {} }) });

function fakeStore(
  decision: RateLimitDecision,
): RateLimitStore & { consume: ReturnType<typeof vi.fn> } {
  return { consume: vi.fn(async () => decision) };
}

function buildApp(store: RateLimitStore) {
  const router = Router();
  router.get("/limited", asUser, rateLimit("generate", { store }), (_req, res) => {
    res.json({ data: { ok: true } });
  });

  return createApp({ apiRouter: router });
}

describe("rateLimit", () => {
  it("sets RateLimit headers and allows a request inside the bucket", async () => {
    const store = fakeStore({
      allowed: true,
      limit: 10,
      remaining: 7,
      resetSeconds: 3,
      retryAfterSeconds: 0,
    });

    const res = await request(buildApp(store))
      .get("/api/v1/limited")
      .set("Authorization", "Bearer test-token");

    expect(res.status).toBe(200);
    expect(res.headers["ratelimit-limit"]).toBe("10");
    expect(res.headers["ratelimit-remaining"]).toBe("7");
    expect(res.headers["ratelimit-reset"]).toBe("3");
    expect(res.headers["retry-after"]).toBeUndefined();
  });

  it("returns 429 with Retry-After when the bucket is empty", async () => {
    const store = fakeStore({
      allowed: false,
      limit: 10,
      remaining: 0,
      resetSeconds: 4,
      retryAfterSeconds: 2,
    });

    const res = await request(buildApp(store))
      .get("/api/v1/limited")
      .set("Authorization", "Bearer test-token");

    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("RATE_LIMITED");
    expect(res.headers["retry-after"]).toBe("2");
    expect(res.headers["ratelimit-remaining"]).toBe("0");
    expect(typeof res.body.error.requestId).toBe("string");
  });

  it("returns 401 without a user and never touches the store", async () => {
    const store = fakeStore({
      allowed: true,
      limit: 10,
      remaining: 9,
      resetSeconds: 1,
      retryAfterSeconds: 0,
    });

    const res = await request(buildApp(store)).get("/api/v1/limited");

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(store.consume).not.toHaveBeenCalled();
  });
});
