import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { Router } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { createDb } from "../../src/db/client.js";
import { createIdempotencyStore } from "../../src/db/repositories/idempotency.repository.js";
import { createQuotaStore } from "../../src/db/repositories/quota.repository.js";
import { createRateLimitStore } from "../../src/db/repositories/rateLimit.repository.js";
import { usersInAuth } from "../../src/db/schema/index.js";
import { authenticate } from "../../src/middleware/authenticate.js";
import { idempotency } from "../../src/middleware/idempotency.js";
import { quota } from "../../src/middleware/quota.js";
import { rateLimit } from "../../src/middleware/rateLimit.js";

const migrationsFolder = fileURLToPath(new URL("../../src/db/migrations", import.meta.url));
const PERIOD_START = "2026-12-01";
const periodNow = () => new Date("2026-12-10T00:00:00Z");

let container: StartedPostgreSqlContainer;
let connection: ReturnType<typeof createDb>;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").start();
  connection = createDb(container.getConnectionUri());
  await migrate(connection.db, { migrationsFolder });
}, 120_000);

afterAll(async () => {
  await connection?.client.end();
  await container?.stop();
});

async function createUser(): Promise<string> {
  const id = randomUUID();
  await connection.db.insert(usersInAuth).values({ id });
  return id;
}

function appFor(userId: string, router: Router) {
  const asUser = authenticate({ verify: async () => ({ id: userId, claims: {} }) });
  const limited = Router();
  limited.use(asUser);
  limited.use(router);

  return createApp({ apiRouter: limited });
}

/** Sends every request with a bearer token; the test verifier accepts any. */
const signedIn = (app: ReturnType<typeof createApp>) =>
  request.agent(app).set("Authorization", "Bearer test-token");

async function waitFor<T>(check: () => Promise<T | undefined>, timeoutMs = 5_000): Promise<T> {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    const value = await check();
    if (value !== undefined) {
      return value;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }

  throw new Error("condition was not met before the timeout");
}

async function usageCount(userId: string): Promise<number> {
  const rows = await connection.client<{ count: number }[]>`
    select count from monthly_feature_usage
    where user_id = ${userId} and kind = 'lesson' and period_start = ${PERIOD_START}
  `;
  return Number(rows[0]?.count ?? 0);
}

describe("API-04 against Postgres", () => {
  it("never lets 20 parallel requests exceed the quota", async () => {
    const userId = await createUser();
    const store = createQuotaStore(connection.db);

    const router = Router();
    router.post("/quota", quota("lesson", { store, limit: 5, now: periodNow }), (_req, res) => {
      res.json({ data: { ok: true } });
    });

    const app = appFor(userId, router);
    const responses = await Promise.all(
      Array.from({ length: 20 }, () => signedIn(app).post("/api/v1/quota")),
    );
    expect(responses.filter((res) => res.status === 200)).toHaveLength(5);
    const rejected = responses.filter((res) => res.status === 429);
    expect(rejected).toHaveLength(15);
    for (const res of rejected) {
      expect(res.body.error.code).toBe("QUOTA_EXCEEDED");
    }

    await expect(
      waitFor(async () => {
        const count = await usageCount(userId);
        return count === 5 ? count : undefined;
      }),
    ).resolves.toBe(5);
  });

  it("releases the reservation when the handler fails", async () => {
    const userId = await createUser();
    const store = createQuotaStore(connection.db);
    const options = { store, limit: 1, now: periodNow };

    const router = Router();
    router.post("/fail", quota("lesson", options), () => {
      throw new Error("generation failed");
    });
    router.post("/ok", quota("lesson", options), (_req, res) => {
      res.json({ data: { ok: true } });
    });

    const app = appFor(userId, router);
    const failed = await signedIn(app).post("/api/v1/fail");
    expect(failed.status).toBe(500);

    await waitFor(async () => {
      const rows = await connection.client<{ count: number }[]>`
        select count(*)::int as count from quota_reservations where user_id = ${userId}
      `;
      return Number(rows[0]?.count ?? 0) === 0 ? true : undefined;
    });
    await expect(usageCount(userId)).resolves.toBe(0);

    const retried = await signedIn(app).post("/api/v1/ok");
    expect(retried.status).toBe(200);

    await expect(
      waitFor(async () => {
        const count = await usageCount(userId);
        return count === 1 ? count : undefined;
      }),
    ).resolves.toBe(1);
  });

  it("returns the stored response for the same Idempotency-Key", async () => {
    const userId = await createUser();
    const store = createIdempotencyStore(connection.db);
    let calls = 0;

    const router = Router();
    router.post("/idempotent", idempotency({ store }), (_req, res) => {
      calls += 1;
      res.json({ data: { count: calls } });
    });

    const app = appFor(userId, router);
    const first = await signedIn(app)
      .post("/api/v1/idempotent")
      .set("Idempotency-Key", "key-1")
      .send({ topic: "fractions" });
    expect(first.status).toBe(200);
    expect(first.body.data).toEqual({ count: 1 });

    await waitFor(async () => {
      const rows = await connection.client<{ status: string }[]>`
        select status from idempotency_keys where user_id = ${userId} and key = 'key-1'
      `;
      return rows[0]?.status === "completed" ? true : undefined;
    });

    const replay = await signedIn(app)
      .post("/api/v1/idempotent")
      .set("Idempotency-Key", "key-1")
      .send({ topic: "fractions" });
    expect(replay.status).toBe(200);
    expect(replay.body.data).toEqual({ count: 1 });
    expect(replay.headers["idempotent-replayed"]).toBe("true");
    expect(calls).toBe(1);

    const conflict = await signedIn(app)
      .post("/api/v1/idempotent")
      .set("Idempotency-Key", "key-1")
      .send({ topic: "algebra" });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe("CONFLICT");
  });

  it("never allows more concurrent requests than the token bucket capacity", async () => {
    const userId = await createUser();
    const store = createRateLimitStore(connection.db);

    const router = Router();
    router.get(
      "/limit",
      rateLimit("generate", { store, capacity: 3, refillPerSecond: 0 }),
      (_req, res) => {
        res.json({ data: { ok: true } });
      },
    );

    const app = appFor(userId, router);
    const responses = await Promise.all(
      Array.from({ length: 10 }, () => signedIn(app).get("/api/v1/limit")),
    );

    expect(responses.filter((res) => res.status === 200)).toHaveLength(3);
    const rejected = responses.filter((res) => res.status === 429);
    expect(rejected).toHaveLength(7);
    for (const res of rejected) {
      expect(res.body.error.code).toBe("RATE_LIMITED");
    }
  });

  it("lets a retry take over an idempotency key left unfinished by a dead request", async () => {
    const userId = await createUser();
    const store = createIdempotencyStore(connection.db);
    const first = await store.begin({ userId, key: "stale-key", requestHash: "h" });
    expect(first.outcome).toBe("started");

    // Still fresh: another request with the key is told it is in progress.
    expect((await store.begin({ userId, key: "stale-key", requestHash: "h" })).outcome).toBe(
      "in_progress",
    );

    await connection.client`
      update idempotency_keys set created_at = now() - interval '11 minutes'
      where user_id = ${userId} and key = 'stale-key'
    `;
    expect((await store.begin({ userId, key: "stale-key", requestHash: "h" })).outcome).toBe(
      "started",
    );
    // Taking it over makes it fresh again, so two retries cannot both run.
    expect((await store.begin({ userId, key: "stale-key", requestHash: "h" })).outcome).toBe(
      "in_progress",
    );
  });
});
