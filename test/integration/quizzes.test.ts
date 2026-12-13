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
import { savedQuizzes, usersInAuth } from "../../src/db/schema/index.js";
import { authenticate } from "../../src/middleware/authenticate.js";
import { createQuizzesModule } from "../../src/modules/quizzes/index.js";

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

const sampleQuiz = {
  multipleChoice: [
    {
      question: "What makes water evaporate?",
      options: { A: "Heat", B: "Salt", C: "Wind", D: "Sand" },
      answer: "A",
    },
  ],
  shortAnswer: [{ question: "Name one form of precipitation.", answer: "Rain" }],
};

async function createUser(): Promise<string> {
  const id = randomUUID();
  await connection.db.insert(usersInAuth).values({ id });
  return id;
}

function appFor(userId: string) {
  const router = Router();
  router.use(
    "/quizzes",
    createQuizzesModule(connection.db, {
      authenticate: authenticate({ verify: async () => ({ id: userId, claims: {} }) }),
      gateway: { generateStructured: async () => ({ data: sampleQuiz, retried: false }) as never },
    }),
  );
  return createApp({ apiRouter: router });
}

const withToken = (agent: request.Test) => agent.set("Authorization", "Bearer test-token");
const body = {
  lessonContent: "Synthetic lesson about the water cycle.",
  subject: "Basic Science",
  classLevel: "JSS 1",
};

describe("AI-11 quizzes against Postgres", () => {
  it("saves the quiz with subject and class under the caller's id", async () => {
    const userA = await createUser();
    const res = await withToken(request(appFor(userA)).post("/api/v1/quizzes")).send(body);

    expect(res.status).toBe(201);
    const [row] = await connection.db
      .select()
      .from(savedQuizzes)
      .where(eq(savedQuizzes.id, res.body.data.id));
    expect(row).toMatchObject({
      userId: userA,
      subject: "Basic Science",
      classLevel: "JSS 1",
      quiz: sampleQuiz,
    });
  });

  it("keeps user A's quizzes hidden from user B", async () => {
    const userA = await createUser();
    const userB = await createUser();
    const id = (await withToken(request(appFor(userA)).post("/api/v1/quizzes")).send(body)).body
      .data.id as string;
    const path = `/api/v1/quizzes/${id}`;
    const asB = appFor(userB);

    expect((await withToken(request(asB).get("/api/v1/quizzes"))).body.data).toEqual([]);
    expect((await withToken(request(asB).get(path))).status).toBe(404);
    expect((await withToken(request(asB).patch(path)).send({ title: "taken" })).status).toBe(404);
    expect((await withToken(request(asB).delete(path))).status).toBe(404);

    const [row] = await connection.db.select().from(savedQuizzes).where(eq(savedQuizzes.id, id));
    expect(row?.title).not.toBe("taken");
    expect((await withToken(request(appFor(userA)).delete(path))).status).toBe(204);
  });
});
