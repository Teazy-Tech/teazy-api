import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";

describe("notFound", () => {
  it("returns a 404 envelope with a requestId", async () => {
    const res = await request(createApp()).get("/does-not-exist");

    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: "NOT_FOUND" });
    expect(typeof res.body.error.requestId).toBe("string");
    expect(res.headers["x-request-id"]).toBe(res.body.error.requestId);
  });
});
