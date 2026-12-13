import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { Router } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { createDb } from "../../src/db/client.js";
import { profiles, usersInAuth, userRoles } from "../../src/db/schema/index.js";
import { authenticate } from "../../src/middleware/authenticate.js";
import { createCurriculumModule } from "../../src/modules/curriculum/index.js";
import type { Curriculum } from "../../src/modules/curriculum/curriculum.repository.js";
import { createMeModule } from "../../src/modules/me/index.js";

const migrationsFolder = fileURLToPath(new URL("../../src/db/migrations", import.meta.url));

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

async function createUser(options: {
  displayName: string;
  role?: "admin" | "user";
}): Promise<string> {
  const id = randomUUID();
  await connection.db.insert(usersInAuth).values({ id });
  await connection.db.insert(profiles).values({ id, displayName: options.displayName });

  if (options.role !== undefined) {
    await connection.db.insert(userRoles).values({ userId: id, role: options.role });
  }

  return id;
}

function appFor(userId: string, email?: string) {
  const router = Router();
  router.use("/curricula", createCurriculumModule(connection.db));
  router.use(
    "/me",
    createMeModule(connection.db, {
      authenticate: authenticate({
        verify: async () => ({
          id: userId,
          ...(email === undefined ? {} : { email }),
          claims: {},
        }),
      }),
    }),
  );

  return createApp({ apiRouter: router });
}

const withToken = (agent: request.Test) => agent.set("Authorization", "Bearer test-token");

describe("API-06 against Postgres", () => {
  it("serves the seeded curricula with one class list each", async () => {
    const app = appFor(randomUUID());
    const res = await request(app).get("/api/v1/curricula");

    expect(res.status).toBe(200);

    const curricula = res.body.data as Curriculum[];
    expect(curricula).toHaveLength(5);

    const nigeria = curricula.find((item) => item.id === "nigeria-nerdc");
    expect(nigeria).toBeDefined();
    if (nigeria === undefined) {
      throw new Error("nigeria-nerdc was not seeded");
    }
    expect(nigeria.classLevels).toContain("SS 2");
    expect(nigeria.classLevels).not.toContain("SSS 2");
    expect(new Set(nigeria.classLevels).size).toBe(nigeria.classLevels.length);
    expect(nigeria.subjects).toContain("Mathematics");

    const waec = curricula.find((item) => item.id === "waec");
    expect(waec).toBeDefined();
    if (waec === undefined) {
      throw new Error("waec was not seeded");
    }
    expect(waec.classLevels).toEqual(["SS 3"]);

    for (const item of curricula) {
      expect(item.classLevels.length).toBeGreaterThan(0);
      expect(item.subjects.length).toBeGreaterThan(0);
    }
  });

  it("returns the signed-in profile with role and email", async () => {
    const userId = await createUser({ displayName: "Ada", role: "admin" });
    const app = appFor(userId, "ada@example.com");

    const res = await withToken(request(app).get("/api/v1/me"));

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: userId,
      email: "ada@example.com",
      displayName: "Ada",
      role: "admin",
    });
  });

  it("updates only the signed-in user's profile", async () => {
    const userId = await createUser({ displayName: "Ada", role: "user" });
    const otherId = await createUser({ displayName: "Bob", role: "user" });
    const app = appFor(userId, "ada@example.com");

    const res = await withToken(
      request(app).patch("/api/v1/me").send({ displayName: "Ada Lovelace" }),
    );

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ displayName: "Ada Lovelace", role: "user" });

    const updated = await connection.db.query.profiles.findFirst({
      where: eq(profiles.id, userId),
    });
    const untouched = await connection.db.query.profiles.findFirst({
      where: eq(profiles.id, otherId),
    });

    expect(updated?.displayName).toBe("Ada Lovelace");
    expect(untouched?.displayName).toBe("Bob");
  });

  it("returns 401 on /me without a token", async () => {
    const res = await request(appFor(randomUUID())).get("/api/v1/me");

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });
});
