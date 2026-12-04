import { Router } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createApp } from "../app.js";
import { validate } from "./validate.js";

const CreateBody = z.object({
  title: z.string().min(1),
  count: z.number().int(),
});

const ListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50),
});

function buildApp() {
  const router = Router();
  router.post("/", validate({ body: CreateBody, query: ListQuery }), (req, res) => {
    res.json({ data: { body: req.body, query: req.query } });
  });

  return createApp({ apiRouter: router });
}

describe("validate", () => {
  it("replaces body and query with parsed, typed values", async () => {
    const res = await request(buildApp())
      .post("/api/v1/?limit=10")
      .send({ title: "Fractions", count: 3 });

    expect(res.status).toBe(200);
    expect(res.body.data.body).toEqual({ title: "Fractions", count: 3 });
    expect(res.body.data.query).toEqual({ limit: 10 });
  });

  it("returns 400 with field errors for invalid input", async () => {
    const res = await request(buildApp())
      .post("/api/v1/?limit=999")
      .send({ title: "", count: "three" });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");

    const fields = res.body.error.details.fields as Record<string, string[]>;
    expect(fields["body.title"]).toBeDefined();
    expect(fields["body.count"]).toBeDefined();
    expect(fields["query.limit"]).toBeDefined();
    expect(typeof res.body.error.requestId).toBe("string");
  });

  it("rejects a missing body", async () => {
    const res = await request(buildApp()).post("/api/v1/?limit=10");

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");

    const fields = res.body.error.details.fields as Record<string, string[]>;
    expect(Object.keys(fields).some((key) => key.startsWith("body"))).toBe(true);
  });
});
