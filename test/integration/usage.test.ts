import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { Router } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { createDb } from "../../src/db/client.js";
import {
  assessmentCredits,
  monthlyAssessmentUsage,
  monthlyFeatureUsage,
  subscriptions,
  usersInAuth,
  videoCredits,
} from "../../src/db/schema/index.js";
import { authenticate } from "../../src/middleware/authenticate.js";
import { createUsageModule } from "../../src/modules/usage/index.js";

const migrationsFolder = fileURLToPath(new URL("../../src/db/migrations", import.meta.url));
const NOW = new Date("2026-12-10T12:00:00Z");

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

function appFor(userId: string) {
  const router = Router();
  router.use(
    "/usage",
    createUsageModule(connection.db, {
      authenticate: authenticate({ verify: async () => ({ id: userId, claims: {} }) }),
      now: () => NOW,
    }),
  );
  return createApp({ apiRouter: router });
}

const getUsage = (userId: string) =>
  request(appFor(userId)).get("/api/v1/usage").set("Authorization", "Bearer test-token");

describe("GET /usage against Postgres", () => {
  it("gives a new user the free allowances with nothing used", async () => {
    const res = await getUsage(await createUser());

    expect(res.status).toBe(200);
    expect(res.body.data.plan).toBe("free");
    expect(res.body.data.features.lesson).toEqual({ used: 0, limit: 10, remaining: 10 });
    expect(res.body.data.assessment).toMatchObject({ used: 0, limit: 2, remaining: 2 });
  });

  it("counts this month's uses, not last month's, and the user's own only", async () => {
    const userA = await createUser();
    const userB = await createUser();
    await connection.db.insert(monthlyFeatureUsage).values([
      { userId: userA, kind: "lesson", periodStart: "2026-12-01", count: 4 },
      { userId: userA, kind: "lesson", periodStart: "2026-11-01", count: 9 },
      { userId: userA, kind: "writing", periodStart: "2026-12-01", count: 1 },
      { userId: userB, kind: "lesson", periodStart: "2026-12-01", count: 8 },
    ]);

    const a = await getUsage(userA);
    const b = await getUsage(userB);

    expect(a.body.data.features.lesson.used).toBe(4);
    expect(a.body.data.assessment.used).toBe(1);
    expect(b.body.data.features.lesson.used).toBe(8);
    expect(b.body.data.assessment.used).toBe(0);
  });

  it("reads purchased video and assessment credits for the user only", async () => {
    const userA = await createUser();
    const userB = await createUser();
    await connection.db.insert(videoCredits).values([
      { userId: userA, remaining: 3 },
      { userId: userB, remaining: 9 },
    ]);
    await connection.db.insert(assessmentCredits).values({ userId: userA, remaining: 7 });

    const res = await getUsage(userA);

    expect(res.body.data.features.video.credits).toBe(3);
    expect(res.body.data.assessment.packRemaining).toBe(7);
    expect((await getUsage(userB)).body.data.assessment.packRemaining).toBe(0);
  });

  it("reports an active Teazy AI Pro subscription as unlimited with scripts from the assessment table", async () => {
    const userId = await createUser();
    await connection.db.insert(subscriptions).values({
      userId,
      status: "active",
      plan: "standard",
      currentPeriodEnd: new Date("2027-01-05T00:00:00Z"),
    });
    await connection.db
      .insert(monthlyAssessmentUsage)
      .values({ userId, periodStart: "2026-12-01", uploadsUsed: 12 });

    const res = await getUsage(userId);

    expect(res.body.data.plan).toBe("standard");
    expect(res.body.data.features.lesson).toEqual({ used: 0, limit: null, remaining: null });
    expect(res.body.data.assessment).toMatchObject({ used: 12, limit: 40, remaining: 28 });
  });

  it("anchors Assessment Pro to its subscription period and reports pro_monthly as pro", async () => {
    const userId = await createUser();
    await connection.db.insert(subscriptions).values({
      userId,
      status: "active",
      plan: "pro_monthly",
      currentPeriodEnd: new Date("2026-12-25T00:00:00Z"),
    });
    await connection.db
      .insert(monthlyAssessmentUsage)
      .values({ userId, periodStart: "2026-11-25", uploadsUsed: 100 });

    const res = await getUsage(userId);

    expect(res.body.data.plan).toBe("pro");
    expect(res.body.data.assessment).toMatchObject({
      periodStart: "2026-11-25",
      used: 100,
      limit: 1000,
      remaining: 900,
    });
  });

  it("treats an expired subscription as free", async () => {
    const userId = await createUser();
    await connection.db.insert(subscriptions).values({
      userId,
      status: "expired",
      plan: "standard",
      currentPeriodEnd: new Date("2026-11-01T00:00:00Z"),
    });

    expect((await getUsage(userId)).body.data.plan).toBe("free");
  });

  it("requires a bearer token", async () => {
    const router = Router();
    router.use("/usage", createUsageModule(connection.db, { now: () => NOW }));
    const res = await request(createApp({ apiRouter: router })).get("/api/v1/usage");

    expect(res.status).toBe(401);
  });
});
