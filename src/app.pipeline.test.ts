import { Router } from "express";
import { generateKeyPair, jwtVerify, SignJWT } from "jose";
import { pino } from "pino";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createApp } from "./app.js";
import { authenticate, type TokenVerifier } from "./middleware/authenticate.js";
import { validate } from "./middleware/validate.js";

const keys = await generateKeyPair("RS256");

const verify: TokenVerifier = async (token) => {
  const { payload } = await jwtVerify(token, keys.publicKey);

  if (typeof payload.sub !== "string") {
    throw new Error("token has no subject");
  }

  return { id: payload.sub, claims: payload };
};

const CreateLessonBody = z.object({ title: z.string().min(1) });

function sign(): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "RS256" })
    .setSubject("teacher-1")
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(keys.privateKey);
}

function buildApp() {
  const lines: string[] = [];
  const logger = pino({ level: "info" }, { write: (line: string) => lines.push(line) });

  const router = Router();
  router.post(
    "/lessons",
    authenticate({ verify }),
    validate({ body: CreateLessonBody }),
    (req, res) => {
      res.json({ data: { title: req.body.title } });
    },
  );
  router.get("/boom", () => {
    throw new Error("internal secret");
  });

  const app = createApp({ logger, apiRouter: router });
  return { app, lines };
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

describe("request pipeline", () => {
  it("returns a 401 envelope for a bad JWT", async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post("/api/v1/lessons")
      .set("Authorization", "Bearer garbage")
      .send({ title: "Algebra" });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(res.body.error.requestId).toBe(res.headers["x-request-id"]);
  });

  it("returns 400 with field errors for a Zod failure", async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post("/api/v1/lessons")
      .set("Authorization", `Bearer ${await sign()}`)
      .send({ title: "" });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.details.fields["body.title"]).toBeDefined();
  });

  it("never leaks a stack trace for unexpected errors", async () => {
    const { app } = buildApp();
    const res = await request(app).get("/api/v1/boom");

    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL");
    expect(JSON.stringify(res.body)).not.toContain("internal secret");
  });

  it("includes a requestId on every log line", async () => {
    const { app, lines } = buildApp();

    await request(app).get("/healthz");
    await request(app)
      .post("/api/v1/lessons")
      .set("Authorization", `Bearer ${await sign()}`)
      .send({ title: "Algebra" });
    await request(app).get("/api/v1/boom");
    await flush();

    const records = lines
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);

    expect(records.length).toBeGreaterThan(0);
    for (const record of records) {
      expect(typeof record.requestId).toBe("string");
    }
  });
});
