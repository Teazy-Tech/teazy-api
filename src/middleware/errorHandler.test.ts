import { Router } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { AppError, DEFAULT_ERROR_MESSAGES } from "../core/errors.js";

function buildApp(reportError = vi.fn()) {
  const router = Router();
  router.get("/conflict", () => {
    throw new AppError("CONFLICT", { message: "Already exists", details: { id: 1 } });
  });
  router.get("/boom", () => {
    throw new Error("secret database password");
  });

  return { app: createApp({ apiRouter: router, reportError }), reportError };
}

describe("errorHandler", () => {
  it("maps AppError codes to status and envelope", async () => {
    const { app, reportError } = buildApp();
    const res = await request(app).get("/api/v1/conflict");

    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      code: "CONFLICT",
      message: "Already exists",
      details: { id: 1 },
    });
    expect(typeof res.body.error.requestId).toBe("string");
    expect(reportError).not.toHaveBeenCalled();
  });

  it("hides internals for unknown errors and reports them", async () => {
    const { app, reportError } = buildApp();
    const res = await request(app).get("/api/v1/boom");

    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL");
    expect(res.body.error.message).toBe(DEFAULT_ERROR_MESSAGES.INTERNAL);

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("secret database password");
    expect(serialized).not.toContain("stack");

    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
  });
});
