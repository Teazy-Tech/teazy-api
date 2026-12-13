import { randomUUID } from "node:crypto";
import { Router } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import type {
  IdempotencyBeginInput,
  IdempotencyBeginResult,
  IdempotencyCompleteInput,
  IdempotencyStore,
} from "../db/repositories/idempotency.repository.js";
import { authenticate } from "./authenticate.js";
import { idempotency } from "./idempotency.js";

const asUser = authenticate({ verify: async () => ({ id: "user-1", claims: {} }) });

interface Entry {
  id: string;
  requestHash: string;
  statusCode?: number;
  body?: unknown;
  completed: boolean;
}

function createFakeStore() {
  const entries = new Map<string, Entry>();

  const store: IdempotencyStore = {
    async begin({ key, requestHash }: IdempotencyBeginInput): Promise<IdempotencyBeginResult> {
      const existing = entries.get(key);

      if (existing === undefined) {
        const entry: Entry = { id: randomUUID(), requestHash, completed: false };
        entries.set(key, entry);
        return { outcome: "started", id: entry.id };
      }

      if (existing.requestHash !== requestHash) {
        return { outcome: "conflict" };
      }

      if (existing.completed && existing.statusCode !== undefined) {
        return { outcome: "replay", statusCode: existing.statusCode, body: existing.body };
      }

      return { outcome: "in_progress" };
    },

    async complete({ id, statusCode, body }: IdempotencyCompleteInput) {
      for (const entry of entries.values()) {
        if (entry.id === id) {
          entry.completed = true;
          entry.statusCode = statusCode;
          entry.body = body;
        }
      }
    },

    async abandon(id: string) {
      for (const [key, entry] of entries) {
        if (entry.id === id) {
          entries.delete(key);
        }
      }
    },
  };

  return store;
}

function buildApp(store: IdempotencyStore) {
  let calls = 0;

  const router = Router();
  router.post("/idempotent", asUser, idempotency({ store }), (_req, res) => {
    calls += 1;
    res.json({ data: { count: calls } });
  });
  router.post("/fails-once", asUser, idempotency({ store }), (_req, res) => {
    calls += 1;
    if (calls === 1) {
      throw new Error("first attempt failed");
    }
    res.json({ data: { count: calls } });
  });

  return { app: createApp({ apiRouter: router }), calls: () => calls };
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

describe("idempotency", () => {
  it("requires an Idempotency-Key when required", async () => {
    const { app, calls } = buildApp(createFakeStore());

    const res = await request(app)
      .post("/api/v1/idempotent")
      .set("Authorization", "Bearer test-token")
      .send({ title: "Fractions" });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.details.fields["header.Idempotency-Key"]).toBeDefined();
    expect(calls()).toBe(0);
  });

  it("replays the stored response for the same key and request", async () => {
    const { app, calls } = buildApp(createFakeStore());

    const first = await request(app)
      .post("/api/v1/idempotent")
      .set("Authorization", "Bearer test-token")
      .set("Idempotency-Key", "key-1")
      .send({ title: "Fractions" });
    await flush();

    const second = await request(app)
      .post("/api/v1/idempotent")
      .set("Authorization", "Bearer test-token")
      .set("Idempotency-Key", "key-1")
      .send({ title: "Fractions" });

    expect(first.status).toBe(200);
    expect(first.body.data).toEqual({ count: 1 });
    expect(second.status).toBe(200);
    expect(second.body.data).toEqual({ count: 1 });
    expect(second.headers["idempotent-replayed"]).toBe("true");
    expect(calls()).toBe(1);
  });

  it("returns 409 when the same key is used for a different request", async () => {
    const { app } = buildApp(createFakeStore());

    await request(app)
      .post("/api/v1/idempotent")
      .set("Authorization", "Bearer test-token")
      .set("Idempotency-Key", "key-2")
      .send({ title: "Fractions" });
    await flush();

    const res = await request(app)
      .post("/api/v1/idempotent")
      .set("Authorization", "Bearer test-token")
      .set("Idempotency-Key", "key-2")
      .send({ title: "Algebra" });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CONFLICT");
  });

  it("releases the key after a failure so the request can be retried", async () => {
    const { app, calls } = buildApp(createFakeStore());

    const failed = await request(app)
      .post("/api/v1/fails-once")
      .set("Authorization", "Bearer test-token")
      .set("Idempotency-Key", "key-3")
      .send({});
    await flush();

    const retried = await request(app)
      .post("/api/v1/fails-once")
      .set("Authorization", "Bearer test-token")
      .set("Idempotency-Key", "key-3")
      .send({});

    expect(failed.status).toBe(500);
    expect(retried.status).toBe(200);
    expect(retried.body.data).toEqual({ count: 2 });
    expect(calls()).toBe(2);
  });
});
