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
import {
  savedAssessments,
  savedLessons,
  savedMarkingSchemes,
  savedQuizzes,
  savedResources,
  usersInAuth,
} from "../../src/db/schema/index.js";
import { authenticate } from "../../src/middleware/authenticate.js";
import { createWorkspaceModule } from "../../src/modules/workspace/index.js";
import type { WorkspaceItemDto } from "../../src/modules/workspace/workspace.service.js";

const migrationsFolder = fileURLToPath(new URL("../../src/db/migrations", import.meta.url));

let container: StartedPostgreSqlContainer;
let connection: ReturnType<typeof createDb>;

const ids = {
  aLesson: randomUUID(),
  aQuiz: randomUUID(),
  aAssessment: randomUUID(),
  aResource: randomUUID(),
  aScheme: randomUUID(),
  bLesson: randomUUID(),
  bQuiz: randomUUID(),
};

interface Seed {
  userId: string;
}

let userA: Seed;
let userB: Seed;

function at(minute: number): Date {
  return new Date(`2026-12-10T10:${String(minute).padStart(2, "0")}:00.000Z`);
}

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").start();
  connection = createDb(container.getConnectionUri());
  await migrate(connection.db, { migrationsFolder });
  ({ userA, userB } = await seed());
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

async function seed(): Promise<{ userA: Seed; userB: Seed }> {
  const aId = await createUser();
  const bId = await createUser();

  await connection.db.insert(savedLessons).values([
    {
      id: ids.aLesson,
      userId: aId,
      title: "Fractions lesson",
      curriculum: "nigeria-nerdc",
      subject: "Mathematics",
      classLevel: "SS 2",
      content: "A lesson about fractions.",
      createdAt: at(0),
    },
    {
      id: ids.bLesson,
      userId: bId,
      title: "Bob's private lesson",
      curriculum: "nigeria-nerdc",
      subject: "Mathematics",
      classLevel: "SS 2",
      content: "User B's content.",
      createdAt: at(5),
    },
  ]);

  await connection.db.insert(savedQuizzes).values([
    {
      id: ids.aQuiz,
      userId: aId,
      title: "Fractions quiz",
      curriculum: "nigeria-nerdc",
      subject: "Mathematics",
      classLevel: "SS 2",
      quiz: {},
      createdAt: at(1),
    },
    {
      id: ids.bQuiz,
      userId: bId,
      title: "Bob's quiz",
      quiz: {},
      createdAt: at(6),
    },
  ]);

  await connection.db.insert(savedAssessments).values({
    id: ids.aAssessment,
    userId: aId,
    title: "Fractions assessment",
    curriculum: "nigeria-nerdc",
    subject: "Mathematics",
    classLevel: "SS 2",
    result: {},
    createdAt: at(2),
  });

  await connection.db.insert(savedResources).values({
    id: ids.aResource,
    userId: aId,
    kind: "worksheet",
    title: "Fractions worksheet",
    content: "Worksheet body.",
    createdAt: at(3),
  });

  await connection.db.insert(savedMarkingSchemes).values({
    id: ids.aScheme,
    userId: aId,
    name: "Fractions marking scheme",
    subject: "Mathematics",
    markingScheme: "1 mark each.",
    createdAt: at(4),
  });

  return { userA: { userId: aId }, userB: { userId: bId } };
}

function appFor(userId: string) {
  const router = Router();
  router.use(
    "/workspace",
    createWorkspaceModule(connection.db, {
      authenticate: authenticate({
        verify: async () => ({ id: userId, claims: {} }),
      }),
    }),
  );

  return createApp({ apiRouter: router });
}

const withToken = (agent: request.Test) => agent.set("Authorization", "Bearer test-token");

describe("API-10 workspace isolation against Postgres", () => {
  it("returns one mixed list scoped to user A, newest first", async () => {
    const res = await withToken(request(appFor(userA.userId)).get("/api/v1/workspace"));

    expect(res.status).toBe(200);

    const items = res.body.data as WorkspaceItemDto[];
    expect(items.map((item) => item.kind)).toEqual([
      "marking-scheme",
      "resource",
      "assessment",
      "quiz",
      "lesson",
    ]);
    expect(items.map((item) => item.id)).toEqual([
      ids.aScheme,
      ids.aResource,
      ids.aAssessment,
      ids.aQuiz,
      ids.aLesson,
    ]);
    expect(items.some((item) => item.id === ids.bLesson || item.id === ids.bQuiz)).toBe(false);
    expect(res.body.meta.nextCursor).toBeNull();
  });

  it("filters the mixed list by kind", async () => {
    const res = await withToken(request(appFor(userA.userId)).get("/api/v1/workspace?kind=lesson"));

    expect(res.status).toBe(200);
    const items = res.body.data as WorkspaceItemDto[];
    expect(items).toHaveLength(1);
    expect(items[0]?.id).toBe(ids.aLesson);
    expect(items[0]?.kind).toBe("lesson");
  });

  it("filters by curriculum, class and subject", async () => {
    const res = await withToken(
      request(appFor(userA.userId)).get(
        "/api/v1/workspace?curriculum=nigeria-nerdc&class=SS%202&subject=Mathematics",
      ),
    );

    expect(res.status).toBe(200);
    const items = res.body.data as WorkspaceItemDto[];
    expect(items.map((item) => item.kind)).toEqual(["assessment", "quiz", "lesson"]);
  });

  it("searches titles and names case-insensitively", async () => {
    const res = await withToken(request(appFor(userA.userId)).get("/api/v1/workspace?q=FRACTIONS"));

    expect(res.status).toBe(200);
    const items = res.body.data as WorkspaceItemDto[];
    // "Fractions" is in the title of all five of user A's items; user B's are never returned.
    expect(items.map((item) => item.id)).toEqual([
      ids.aScheme,
      ids.aResource,
      ids.aAssessment,
      ids.aQuiz,
      ids.aLesson,
    ]);
  });

  it("pages the mixed list with an opaque cursor without duplicates", async () => {
    const collected: string[] = [];
    let cursor: string | null = null;

    for (let page = 0; page < 5; page += 1) {
      const query: string =
        `limit=2` + (cursor === null ? "" : `&cursor=${encodeURIComponent(cursor)}`);
      const res = await withToken(request(appFor(userA.userId)).get(`/api/v1/workspace?${query}`));

      expect(res.status).toBe(200);
      collected.push(...(res.body.data as WorkspaceItemDto[]).map((item) => item.id));
      cursor = res.body.meta.nextCursor as string | null;

      if (cursor === null) {
        break;
      }
    }

    expect(collected).toEqual([
      ids.aScheme,
      ids.aResource,
      ids.aAssessment,
      ids.aQuiz,
      ids.aLesson,
    ]);
  });

  it("deletes an item owned by user A", async () => {
    const res = await withToken(
      request(appFor(userA.userId)).delete(`/api/v1/workspace/lesson/${ids.aLesson}`),
    );

    expect(res.status).toBe(204);

    const row = await connection.db.query.savedLessons.findFirst({
      where: eq(savedLessons.id, ids.aLesson),
    });
    expect(row).toBeUndefined();

    const list = await withToken(request(appFor(userA.userId)).get("/api/v1/workspace"));
    expect((list.body.data as WorkspaceItemDto[]).some((item) => item.id === ids.aLesson)).toBe(
      false,
    );
  });

  it("cannot delete another user's item", async () => {
    const res = await withToken(
      request(appFor(userA.userId)).delete(`/api/v1/workspace/lesson/${ids.bLesson}`),
    );

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");

    const stillThere = await connection.db.query.savedLessons.findFirst({
      where: eq(savedLessons.id, ids.bLesson),
    });
    expect(stillThere).toBeDefined();
  });

  it("rejects an unknown kind on delete", async () => {
    const res = await withToken(
      request(appFor(userA.userId)).delete(`/api/v1/workspace/video/${randomUUID()}`),
    );

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("returns 401 without a token", async () => {
    const res = await request(appFor(userB.userId)).get("/api/v1/workspace");

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });
});
