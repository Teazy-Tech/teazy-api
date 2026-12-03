import { describe, expect, it, vi } from "vitest";
import { asyncHandler, sendCreated, sendData, toErrorBody, type HttpResponseLike } from "./http.js";

class FakeResponse implements HttpResponseLike {
  statusCode = 0;
  body: unknown;

  status(code: number): HttpResponseLike {
    this.statusCode = code;
    return this;
  }

  json(body: unknown): unknown {
    this.body = body;
    return this;
  }
}

describe("response envelope", () => {
  it("wraps success data, optionally with meta", () => {
    const res = new FakeResponse();
    sendData(res, { id: "1" });

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ data: { id: "1" } });

    const resWithMeta = new FakeResponse();
    sendData(resWithMeta, { id: "1" }, { meta: { nextCursor: "abc" } });
    expect(resWithMeta.body).toEqual({ data: { id: "1" }, meta: { nextCursor: "abc" } });
  });

  it("uses 201 for created resources", () => {
    const res = new FakeResponse();
    sendCreated(res, { id: "1" });

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({ data: { id: "1" } });
  });

  it("builds the error body without leaking request data when absent", () => {
    expect(toErrorBody({ code: "NOT_FOUND", message: "Missing" })).toEqual({
      error: { code: "NOT_FOUND", message: "Missing" },
    });

    expect(
      toErrorBody({ code: "VALIDATION_FAILED", message: "Bad", details: { fields: {} } }, "req-1"),
    ).toEqual({
      error: {
        code: "VALIDATION_FAILED",
        message: "Bad",
        details: { fields: {} },
        requestId: "req-1",
      },
    });
  });
});

describe("asyncHandler", () => {
  it("forwards synchronous throws to next", () => {
    const boom = new Error("sync");
    const next = vi.fn();
    const wrapped = asyncHandler<null, null>(() => {
      throw boom;
    });

    wrapped(null, null, next);

    expect(next).toHaveBeenCalledWith(boom);
  });

  it("forwards rejected promises to next", async () => {
    const boom = new Error("async");
    const next = vi.fn();
    const wrapped = asyncHandler<null, null>(async () => {
      throw boom;
    });

    wrapped(null, null, next);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(next).toHaveBeenCalledWith(boom);
  });

  it("does not call next when the handler succeeds", async () => {
    const next = vi.fn();
    const wrapped = asyncHandler<null, null>(async () => {
      return "done";
    });

    wrapped(null, null, next);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(next).not.toHaveBeenCalled();
  });
});
