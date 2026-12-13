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
import { savedResources, usersInAuth } from "../../src/db/schema/index.js";
import { authenticate } from "../../src/middleware/authenticate.js";
import { createResourcesModule } from "../../src/modules/resources/index.js";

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

const rubric = {
  title: "Water cycle poster",
  levels: ["Excellent", "Good", "Fair", "Needs improvement"],
  criteria: [{ name: "Accuracy", weight: 100, descriptors: ["a", "b", "c", "d"] }],
};

async function createUser(): Promise<string> {
  const id = randomUUID();
  await connection.db.insert(usersInAuth).values({ id });
  return id;
}

function appFor(userId: string) {
  const router = Router();
  router.use(
    "/resources",
    createResourcesModule(connection.db, {
      authenticate: authenticate({ verify: async () => ({ id: userId, claims: {} }) }),
      gateway: { generateStructured: async () => ({ data: rubric, retried: false }) as never },
      imageGateway: { generateImages: async (_task, prompts) => prompts.map(() => null) },
    }),
  );
  return createApp({ apiRouter: router });
}

const withToken = (agent: request.Test) => agent.set("Authorization", "Bearer test-token");

describe("AI-12 resources against Postgres", () => {
  it("saves the resource with its kind and metadata under the caller's id", async () => {
    const userA = await createUser();
    const res = await withToken(request(appFor(userA)).post("/api/v1/resources")).send({
      kind: "rubric",
      topic: "Posters",
      subject: "Basic Science",
    });

    expect(res.status).toBe(201);
    const [row] = await connection.db
      .select()
      .from(savedResources)
      .where(eq(savedResources.id, res.body.data.id));
    expect(row).toMatchObject({ userId: userA, kind: "rubric", title: "Water cycle poster" });
    expect(JSON.parse(row?.content ?? "{}")).toEqual(rubric);
    expect(row?.metadata).toMatchObject({ topic: "Posters", subject: "Basic Science" });
  });

  it("keeps user A's resources hidden from user B", async () => {
    const userA = await createUser();
    const userB = await createUser();
    const id = (
      await withToken(request(appFor(userA)).post("/api/v1/resources")).send({
        kind: "rubric",
        topic: "x",
      })
    ).body.data.id as string;
    const path = `/api/v1/resources/${id}`;
    const asB = appFor(userB);

    expect((await withToken(request(asB).get("/api/v1/resources"))).body.data).toEqual([]);
    expect((await withToken(request(asB).get(path))).status).toBe(404);
    expect((await withToken(request(asB).patch(path)).send({ title: "taken" })).status).toBe(404);
    expect((await withToken(request(asB).delete(path))).status).toBe(404);

    const [row] = await connection.db
      .select()
      .from(savedResources)
      .where(eq(savedResources.id, id));
    expect(row?.title).not.toBe("taken");
    expect((await withToken(request(appFor(userA)).delete(path))).status).toBe(204);
  });
});
