import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { errorHandler } from "./errorHandler.js";
import { notFound } from "./notFound.js";
import { security } from "./security.js";

const ALLOWED = "https://app.example.com";

function buildApp() {
  const app = express();
  app.use(security({ corsOrigins: [ALLOWED], requestTimeoutMs: 50 }));
  app.get("/", (_req, res) => {
    res.json({ ok: true });
  });
  app.get("/slow", () => {
    // Intentionally never responds: the timeout middleware must answer.
  });
  app.use(notFound());
  app.use(errorHandler());
  return app;
}

describe("security", () => {
  it("sets helmet headers", async () => {
    const res = await request(buildApp()).get("/");

    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("allows an allowlisted origin and rejects others", async () => {
    const allowed = await request(buildApp()).get("/").set("Origin", ALLOWED);
    expect(allowed.headers["access-control-allow-origin"]).toBe(ALLOWED);
    expect(allowed.headers["access-control-allow-credentials"]).toBe("true");

    const blocked = await request(buildApp()).get("/").set("Origin", "https://evil.example");
    expect(blocked.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers preflight requests for allowlisted origins", async () => {
    const res = await request(buildApp())
      .options("/")
      .set("Origin", ALLOWED)
      .set("Access-Control-Request-Method", "GET");

    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED);
  });

  it("returns a timeout envelope when a handler never responds", async () => {
    const res = await request(buildApp()).get("/slow");

    expect(res.status).toBe(504);
    expect(res.body.error.code).toBe("REQUEST_TIMEOUT");
  });
});
