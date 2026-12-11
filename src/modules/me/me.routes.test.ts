import { Router, type RequestHandler } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { AppError } from "../../core/errors.js";
import { createMeController } from "./me.controller.js";
import { createMeRouter } from "./me.routes.js";
import type { MeProfile, MeService } from "./me.service.js";

const profile: MeProfile = {
  id: "user-1",
  email: "ada@example.com",
  displayName: "Ada",
  role: "user",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-02T00:00:00.000Z",
};

const asUser: RequestHandler = (req, _res, next) => {
  req.user = { id: "user-1", email: "ada@example.com", claims: {} };
  next();
};

const noUser: RequestHandler = (_req, _res, next) => {
  next(new AppError("UNAUTHENTICATED"));
};

function fakeService(overrides: Partial<MeService> = {}): MeService {
  return {
    getProfile: vi.fn(async () => profile),
    updateProfile: vi.fn(async () => ({ ...profile, displayName: "Ada Lovelace" })),
    ...overrides,
  };
}

function buildApp(service: MeService, authenticate: RequestHandler = asUser) {
  const controller = createMeController(service);
  const router = Router();
  router.use("/me", createMeRouter({ controller, authenticate }));

  return createApp({ apiRouter: router });
}

describe("me routes", () => {
  it("returns the current profile", async () => {
    const res = await request(buildApp(fakeService()))
      .get("/api/v1/me")
      .set("Authorization", "Bearer test-token");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: profile });
  });

  it("passes the token identity and validated body to the service", async () => {
    const service = fakeService();

    const res = await request(buildApp(service))
      .patch("/api/v1/me")
      .set("Authorization", "Bearer test-token")
      .send({ displayName: "Ada Lovelace" });

    expect(res.status).toBe(200);
    expect(service.updateProfile).toHaveBeenCalledWith(
      { userId: "user-1", email: "ada@example.com" },
      { displayName: "Ada Lovelace" },
    );
  });

  it("returns 400 for an invalid body without calling the service", async () => {
    const service = fakeService();

    const res = await request(buildApp(service))
      .patch("/api/v1/me")
      .set("Authorization", "Bearer test-token")
      .send({ displayName: "" });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(service.updateProfile).not.toHaveBeenCalled();
  });

  it("returns 401 without a token", async () => {
    const res = await request(buildApp(fakeService(), noUser)).get("/api/v1/me");

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });
});
