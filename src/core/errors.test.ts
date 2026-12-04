import { describe, expect, it } from "vitest";
import { AppError, DEFAULT_ERROR_MESSAGES, ERROR_STATUS, isAppError } from "./errors.js";

describe("AppError", () => {
  it("maps every code to its HTTP status and default message", () => {
    expect(new AppError("NOT_FOUND").status).toBe(ERROR_STATUS.NOT_FOUND);
    expect(new AppError("NOT_FOUND").status).toBe(404);
    expect(new AppError("NOT_FOUND").message).toBe(DEFAULT_ERROR_MESSAGES.NOT_FOUND);
    expect(new AppError("QUOTA_EXCEEDED").status).toBe(429);
  });

  it("keeps a custom message and structured details", () => {
    const error = new AppError("VALIDATION_FAILED", {
      message: "Fields are wrong",
      details: { fields: { "body.title": ["Required"] } },
    });

    expect(error.message).toBe("Fields are wrong");
    expect(error.details).toEqual({ fields: { "body.title": ["Required"] } });
  });

  it("keeps the cause internal and recognises AppErrors", () => {
    const cause = new Error("database password rejected");
    const error = new AppError("INTERNAL", { cause });

    expect(error.cause).toBe(cause);
    expect(isAppError(error)).toBe(true);
    expect(isAppError(new Error("plain"))).toBe(false);
  });
});
