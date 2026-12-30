import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { asc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDbCallStore } from "../../src/ai/decorators/dbCallStore.js";
import { AiError } from "../../src/ai/errors.js";
import { createAiGateway } from "../../src/ai/gateway.js";
import { createFakeProvider } from "../../src/ai/providers/fake.js";
import { createDb } from "../../src/db/client.js";
import { aiCostByFeatureDaily, aiCostByUserDaily, aiCostDaily } from "../../src/db/schema/ai.js";
import { aiCalls, usersInAuth } from "../../src/db/schema/index.js";

const migrationsFolder = fileURLToPath(new URL("../../src/db/migrations", import.meta.url));
const instantRetry = { extraAttempts: 0, baseDelayMs: 0, sleep: async () => undefined };

let container: StartedPostgreSqlContainer;
let connection: ReturnType<typeof createDb>;
const userA = randomUUID();
const userB = randomUUID();

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").start();
  connection = createDb(container.getConnectionUri());
  await migrate(connection.db, { migrationsFolder });
  await connection.db.insert(usersInAuth).values([{ id: userA }, { id: userB }]);
}, 120_000);

afterAll(async () => {
  await connection?.client.end();
  await container?.stop();
});

beforeEach(async () => {
  await connection.db.delete(aiCalls);
});

function row(
  task: "quiz" | "ocr-handwriting",
  userId: string | undefined,
  costUsd: number,
  at: string,
) {
  return {
    task,
    provider: "gemini" as const,
    model: "gemini-2.5-flash",
    promptVersion: "v1",
    userId,
    inputTokens: 100,
    outputTokens: 50,
    costUsd,
    durationMs: 900,
    ok: true,
    cached: false,
    createdAt: new Date(at),
  };
}

describe("ai_calls metering (OPS-04)", () => {
  it("persists one row per gateway call, failures included, without prompts or output", async () => {
    const meter = createDbCallStore(connection.db);
    const down = new AiError("UNAVAILABLE", "down", { status: 503 });
    const gateway = createAiGateway({
      providers: {
        gemini: createFakeProvider("gemini", ["Synthetic quiz answer", down]),
        openai: createFakeProvider("openai", [down]),
      },
      meter,
      retry: instantRetry,
    });
    const request = {
      messages: [{ role: "user" as const, content: "Synthetic fractions lesson" }],
    };

    await gateway.generate("quiz", request, { promptVersion: "v1", userId: userA });
    await expect(
      gateway.generate(
        "quiz",
        { messages: [{ role: "user", content: "other" }] },
        { userId: userB },
      ),
    ).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });

    const rows = await connection.db.select().from(aiCalls).orderBy(asc(aiCalls.createdAt));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ task: "quiz", userId: userA, ok: true, provider: "gemini" });
    expect(rows[0]!.costUsd).toBeGreaterThan(0);
    expect(rows[1]).toMatchObject({ userId: userB, ok: false, errorCode: "PROVIDER_UNAVAILABLE" });
    expect(JSON.stringify(rows)).not.toMatch(/fractions|Synthetic quiz answer/);

    const listed = await meter.list();
    expect(listed.map((call) => call.userId)).toEqual([userA, userB]);
  });

  it("keeps a call's cost when its user is deleted", async () => {
    const meter = createDbCallStore(connection.db);
    const gone = randomUUID();
    await connection.db.insert(usersInAuth).values({ id: gone });
    await meter.record(row("quiz", gone, 0.01, "2026-12-12T09:00:00Z"));

    await connection.db.delete(usersInAuth).where(eq(usersInAuth.id, gone));

    const [kept] = await connection.db.select().from(aiCalls);
    expect(kept).toMatchObject({ userId: null, costUsd: 0.01 });
  });

  it("shows cost per feature, per user and per UTC day", async () => {
    const meter = createDbCallStore(connection.db);
    await meter.record(row("quiz", userA, 0.5, "2026-12-12T23:30:00Z"));
    await meter.record({ ...row("quiz", userB, 0.25, "2026-12-12T10:00:00Z"), ok: false });
    await meter.record({
      ...row("ocr-handwriting", undefined, 0, "2026-12-12T01:00:00Z"),
      cached: true,
    });
    await meter.record(row("quiz", userA, 2, "2026-12-13T00:30:00Z"));

    const byFeature = await connection.db
      .select()
      .from(aiCostByFeatureDaily)
      .where(eq(aiCostByFeatureDaily.day, "2026-12-12"))
      .orderBy(asc(aiCostByFeatureDaily.task));
    expect(byFeature).toEqual([
      expect.objectContaining({ task: "ocr-handwriting", calls: 1, cachedCalls: 1, costUsd: 0 }),
      expect.objectContaining({
        task: "quiz",
        calls: 2,
        failedCalls: 1,
        costUsd: 0.75,
        inputTokens: 200,
      }),
    ]);

    const daily = await connection.db.select().from(aiCostDaily).orderBy(asc(aiCostDaily.day));
    expect(daily.map(({ day, calls, costUsd }) => ({ day, calls, costUsd }))).toEqual([
      { day: "2026-12-12", calls: 3, costUsd: 0.75 },
      { day: "2026-12-13", calls: 1, costUsd: 2 },
    ]);
  });

  it("isolates users in the per-user view (user A never sees user B's cost)", async () => {
    const meter = createDbCallStore(connection.db);
    await meter.record(row("quiz", userA, 0.5, "2026-12-12T08:00:00Z"));
    await meter.record(row("quiz", userB, 0.25, "2026-12-12T09:00:00Z"));
    await meter.record(row("quiz", undefined, 9, "2026-12-12T09:30:00Z"));

    const forA = await connection.db
      .select()
      .from(aiCostByUserDaily)
      .where(eq(aiCostByUserDaily.userId, userA));
    expect(forA).toEqual([expect.objectContaining({ userId: userA, calls: 1, costUsd: 0.5 })]);

    const everyone = await connection.db.select().from(aiCostByUserDaily);
    expect(everyone.map((entry) => entry.userId).sort()).toEqual([userA, userB].sort());
  });

  it("answers yesterday's cost per feature in one query", async () => {
    const meter = createDbCallStore(connection.db);
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    yesterday.setUTCHours(12, 0, 0, 0);
    await meter.record(row("quiz", userA, 0.4, yesterday.toISOString()));
    await meter.record(row("quiz", userB, 0.6, new Date().toISOString()));

    const rows = await connection.client<{ task: string; cost_usd: string }[]>`
      select task, cost_usd
      from ai_cost_by_feature_daily
      where day = (now() at time zone 'UTC')::date - 1
    `;
    expect(rows).toEqual([{ task: "quiz", cost_usd: "0.400000" }]);
  });
});
