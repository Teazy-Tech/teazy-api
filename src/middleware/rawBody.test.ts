import { Router } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";

function buildApp() {
  const webhookRouter = Router();
  webhookRouter.post("/", (req, res) => {
    res.json({
      data: {
        raw: req.rawBody?.toString("utf8") ?? null,
        bodyIsBuffer: Buffer.isBuffer(req.body),
      },
    });
  });

  const apiRouter = Router();
  apiRouter.post("/parsed", (req, res) => {
    res.json({ data: { body: req.body } });
  });

  return createApp({
    webhooks: [{ path: "/webhooks/test", router: webhookRouter }],
    apiRouter,
  });
}

describe("rawBody", () => {
  it("captures the exact bytes for webhook signature checks", async () => {
    const payload = '{"event":"charge.success","amount":1000}';
    const res = await request(buildApp())
      .post("/webhooks/test")
      .set("Content-Type", "application/json")
      .send(payload);

    expect(res.status).toBe(200);
    expect(res.body.data.raw).toBe(payload);
    expect(res.body.data.bodyIsBuffer).toBe(true);
  });

  it("still parses JSON on normal API routes", async () => {
    const res = await request(buildApp()).post("/api/v1/parsed").send({ hello: "world" });

    expect(res.status).toBe(200);
    expect(res.body.data.body).toEqual({ hello: "world" });
  });
});
