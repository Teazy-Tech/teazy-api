import { randomUUID } from "node:crypto";
import { Router, type RequestHandler } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { createQuizzesController } from "./quizzes.controller.js";
import type { NewQuiz, QuizRow } from "./quizzes.repository.js";
import { createQuizzesRouter } from "./quizzes.routes.js";
import { createQuizzesService, type QuizzesServiceDeps } from "./quizzes.service.js";

type Deps = QuizzesServiceDeps;

const sampleQuiz = {
  multipleChoice: [
    {
      question: "What makes water evaporate?",
      options: { A: "Heat", B: "Salt", C: "Wind only", D: "Sand" },
      answer: "A" as const,
    },
    {
      question: "Clouds are made of?",
      options: { A: "Smoke", B: "Water droplets", C: "Dust", D: "Gas only" },
      answer: "B" as const,
    },
  ],
  shortAnswer: [{ question: "Name one form of precipitation.", answer: "Rain" }],
};

function memoryRepository() {
  const rows = new Map<string, QuizRow>();
  const repo = {
    rows,
    async insert(userId: string, quiz: NewQuiz) {
      const now = new Date("2026-12-14T09:00:00Z");
      const row = { ...quiz, id: randomUUID(), userId, createdAt: now, updatedAt: now };
      rows.set(row.id, row);
      return row;
    },
    async list(userId: string) {
      return [...rows.values()].filter((row) => row.userId === userId);
    },
    async find(userId: string, id: string) {
      const row = rows.get(id);
      return row && row.userId === userId ? row : undefined;
    },
    async update(userId: string, id: string, patch: { title?: string; quiz?: unknown }) {
      const row = await repo.find(userId, id);
      if (!row) return undefined;
      Object.assign(row, patch);
      return row;
    },
    async remove(userId: string, id: string) {
      return (await repo.find(userId, id)) ? rows.delete(id) : false;
    },
  };
  return repo;
}

function structuredGateway(result: unknown | Error = sampleQuiz) {
  return {
    generateStructured: vi.fn(async () => {
      if (result instanceof Error) throw result;
      return { data: result, result: {}, retried: false };
    }),
  };
}

function quotaSpy(allowed = true) {
  const reservation = {
    commit: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
  };
  return { reservation, quota: { reserve: vi.fn(async () => (allowed ? reservation : null)) } };
}

const body = {
  lessonContent: "# The water cycle\nWater evaporates, condenses and falls as rain.",
  subject: "Basic Science",
  classLevel: "JSS 1",
  topic: "The water cycle",
  language: "English",
};

const asUser =
  (id: string): RequestHandler =>
  (req, _res, next) => {
    req.user = { id, claims: {} };
    next();
  };

function appFor(
  userId: string,
  repository: ReturnType<typeof memoryRepository>,
  extra: Partial<Deps> = {},
) {
  const service = createQuizzesService({
    repository: repository as unknown as Deps["repository"],
    gateway: structuredGateway() as unknown as Deps["gateway"],
    ...extra,
  });
  const router = Router();
  router.use(
    "/quizzes",
    createQuizzesRouter({
      controller: createQuizzesController(service),
      authenticate: asUser(userId),
    }),
  );
  return createApp({ apiRouter: router });
}

describe("quizzes routes", () => {
  it("creates a quiz with 201 and lists it for its owner only", async () => {
    const repository = memoryRepository();
    const created = await request(appFor("user-a", repository)).post("/api/v1/quizzes").send(body);

    expect(created.status).toBe(201);
    expect(created.body.data.markingGuide.totalMarks).toBe(4);
    expect(
      (await request(appFor("user-a", repository)).get("/api/v1/quizzes")).body.data,
    ).toHaveLength(1);
    expect(
      (await request(appFor("user-b", repository)).get("/api/v1/quizzes")).body.data,
    ).toHaveLength(0);
  });

  it("answers 429 when the allowance is used up", async () => {
    const res = await request(
      appFor("user-a", memoryRepository(), { quota: quotaSpy(false).quota }),
    )
      .post("/api/v1/quizzes")
      .send(body);
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("QUOTA_EXCEEDED");
  });

  it("requires subject and class level", async () => {
    const res = await request(appFor("user-a", memoryRepository()))
      .post("/api/v1/quizzes")
      .send({ lessonContent: "text" });
    expect(res.status).toBe(400);
  });

  it("rejects question counts outside the allowed range", async () => {
    const app = appFor("user-a", memoryRepository());
    for (const extra of [
      { multipleChoiceCount: 0 },
      { multipleChoiceCount: 31 },
      { shortAnswerCount: 16 },
      { shortAnswerCount: 2.5 },
    ]) {
      const res = await request(app)
        .post("/api/v1/quizzes")
        .send({ ...body, ...extra });
      expect(res.status).toBe(400);
    }
  });

  it("edits, reads and deletes the owner's quiz and hides it from others", async () => {
    const repository = memoryRepository();
    const owner = appFor("user-a", repository);
    const other = appFor("user-b", repository);
    const id = (await request(owner).post("/api/v1/quizzes").send(body)).body.data.id as string;
    const path = `/api/v1/quizzes/${id}`;

    expect((await request(other).get(path)).status).toBe(404);
    expect((await request(other).patch(path).send({ title: "x" })).status).toBe(404);
    expect((await request(other).delete(path)).status).toBe(404);

    const edited = { ...sampleQuiz, shortAnswer: [] };
    const res = await request(owner).patch(path).send({ title: "Week 3 quiz", quiz: edited });
    expect(res.body.data).toMatchObject({ title: "Week 3 quiz", markingGuide: { totalMarks: 2 } });
    expect(
      (
        await request(owner)
          .patch(path)
          .send({ quiz: { multipleChoice: [], shortAnswer: [] } })
      ).status,
    ).toBe(400);
    expect((await request(owner).delete(path)).status).toBe(204);
    expect((await request(owner).get(path)).status).toBe(404);
    expect((await request(owner).get(`/api/v1/quizzes/${randomUUID()}`)).status).toBe(404);
  });
});
