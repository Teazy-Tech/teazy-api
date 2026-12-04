import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";

describe("OpenAPI endpoints", () => {
  it("serves the committed contract at /api/v1/openapi.json", async () => {
    const res = await request(createApp()).get("/api/v1/openapi.json");

    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe("3.1.0");
    expect(res.body.paths["/me"]).toBeDefined();
    expect(res.body.paths["/curricula"]).toBeDefined();
  });

  it("serves Swagger UI only when docs are enabled", async () => {
    const disabled = await request(createApp()).get("/api/docs/");
    expect(disabled.status).toBe(404);

    const enabled = await request(createApp({ exposeDocs: true })).get("/api/docs/");
    expect(enabled.status).toBe(200);
    expect(enabled.text).toContain("Swagger UI");
  });
});
