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
import { lessonEdits, savedLessons, usersInAuth } from "../../src/db/schema/index.js";
import { authenticate } from "../../src/middleware/authenticate.js";
import { createLessonsModule } from "../../src/modules/lessons/index.js";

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

async function createUser(): Promise<string> {
  const id = randomUUID();
  await connection.db.insert(usersInAuth).values({ id });
  return id;
}

function appFor(userId: string) {
  const router = Router();
  router.use(
    "/lessons",
    createLessonsModule(connection.db, {
      authenticate: authenticate({ verify: async () => ({ id: userId, claims: {} }) }),
      gateway: {
        stream: async (_task, _request, options) => {
          options.onText("# The water cycle\n");
          options.onText("Water evaporates.");
          return { text: "# The water cycle\nWater evaporates." } as never;
        },
      },
      imageGateway: { generateImages: async () => ["data:image/png;base64,QQ==", null, null] },
    }),
  );
  return createApp({ apiRouter: router });
}

const withToken = (agent: request.Test) => agent.set("Authorization", "Bearer test-token");

const body = {
  environment: "classroom",
  curriculum: "Nigeria (NERDC)",
  subject: "Basic Science",
  classLevel: "JSS 1",
  topic: "The water cycle",
};

async function generate(userId: string): Promise<string> {
  const res = await withToken(request(appFor(userId)).post("/api/v1/lessons")).send(body);
  expect(res.status).toBe(200);
  const done = res.text.split("\n\n").find((block) => block.startsWith("event: done"));
  const data = JSON.parse(done?.split("\n")[1]?.replace("data: ", "") ?? "{}");
  return data.data.id as string;
}

describe("AI-10 lessons against Postgres", () => {
  it("saves a streamed lesson under the caller's id", async () => {
    const userA = await createUser();
    const id = await generate(userA);

    const [row] = await connection.db.select().from(savedLessons).where(eq(savedLessons.id, id));
    expect(row).toMatchObject({ userId: userA, content: "# The water cycle\nWater evaporates." });
  });

  it("keeps user A's lessons and edits hidden from user B", async () => {
    const userA = await createUser();
    const userB = await createUser();
    const id = await generate(userA);
    const path = `/api/v1/lessons/${id}`;
    const asA = appFor(userA);
    const asB = appFor(userB);

    expect((await withToken(request(asB).get(path))).status).toBe(404);
    expect((await withToken(request(asB).patch(path)).send({ content: "taken" })).status).toBe(404);
    expect((await withToken(request(asB).post(`${path}/images`))).status).toBe(404);
    expect((await withToken(request(asB).delete(path))).status).toBe(404);

    const edited = await withToken(request(asA).patch(path)).send({
      content: "# The water cycle\nWater evaporates and condenses.",
    });
    expect(edited.status).toBe(200);

    const edits = await connection.db
      .select()
      .from(lessonEdits)
      .where(eq(lessonEdits.lessonId, id));
    expect(edits).toHaveLength(1);
    expect(edits[0]).toMatchObject({
      userId: userA,
      beforeSource: "ai",
      insertedLines: 1,
      deletedLines: 1,
    });

    const [row] = await connection.db.select().from(savedLessons).where(eq(savedLessons.id, id));
    expect(row?.content).toContain("condenses");
  });

  it("deletes a lesson and its edit history together", async () => {
    const userA = await createUser();
    const id = await generate(userA);
    const path = `/api/v1/lessons/${id}`;
    await withToken(request(appFor(userA)).patch(path)).send({ content: "changed" });

    expect((await withToken(request(appFor(userA)).delete(path))).status).toBe(204);
    expect(
      await connection.db.select().from(lessonEdits).where(eq(lessonEdits.lessonId, id)),
    ).toHaveLength(0);
  });
});
