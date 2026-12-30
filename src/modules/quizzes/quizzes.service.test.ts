import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { NewQuiz, QuizRow } from "./quizzes.repository.js";
import {
  buildMarkingGuide,
  createQuizzesService,
  type QuizzesServiceDeps,
} from "./quizzes.service.js";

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

function setup(options: { result?: unknown | Error; allowed?: boolean } = {}) {
  const repository = memoryRepository();
  const gateway = structuredGateway(options.result);
  const { quota, reservation } = quotaSpy(options.allowed ?? true);
  const service = createQuizzesService({
    repository: repository as unknown as Deps["repository"],
    gateway: gateway as unknown as Deps["gateway"],
    quota,
  });
  return { service, repository, gateway, quota, reservation };
}

describe("quizzes service", () => {
  it("generates against the quiz schema, saves subject and class, and commits the quota", async () => {
    const { service, gateway, quota, reservation, repository } = setup();

    const quiz = await service.generate("user-a", body);

    expect(gateway.generateStructured).toHaveBeenCalledWith(
      "quiz",
      expect.anything(),
      expect.objectContaining({ messages: expect.any(Array) }),
      expect.objectContaining({ promptVersion: "v2", userId: "user-a" }),
    );
    expect(quiz).toMatchObject({
      title: "The water cycle quiz",
      subject: "Basic Science",
      classLevel: "JSS 1",
      quiz: sampleQuiz,
      markingGuide: { totalMarks: 4 },
    });
    expect(repository.rows.get(quiz.id)?.userId).toBe("user-a");
    expect(quota.reserve).toHaveBeenCalledWith("user-a", "quiz");
    expect(reservation.commit).toHaveBeenCalledTimes(1);
  });

  it("asks for the teacher's question counts and keeps at most that many", async () => {
    const { service, gateway } = setup();

    const quiz = await service.generate("user-a", {
      ...body,
      multipleChoiceCount: 1,
      shortAnswerCount: 0,
    });

    const request = gateway.generateStructured.mock.calls[0] as unknown as [
      string,
      unknown,
      { messages: { content: string }[] },
    ];
    expect(request[2].messages[0]?.content).toContain("Exactly 1 multiple choice + 0 short answer");
    expect(quiz.quiz.multipleChoice).toHaveLength(1);
    expect(quiz.quiz.shortAnswer).toHaveLength(0);
    expect(quiz.markingGuide.totalMarks).toBe(1);
  });

  it("defaults to 8 multiple choice and 2 short answer", async () => {
    const { service, gateway } = setup();
    await service.generate("user-a", body);
    const request = gateway.generateStructured.mock.calls[0] as unknown as [
      string,
      unknown,
      { messages: { content: string }[] },
    ];
    expect(request[2].messages[0]?.content).toContain("Exactly 8 multiple choice + 2 short answer");
  });

  it("refuses with QUOTA_EXCEEDED before calling the model", async () => {
    const { service, gateway } = setup({ allowed: false });
    await expect(service.generate("user-a", body)).rejects.toMatchObject({
      code: "QUOTA_EXCEEDED",
    });
    expect(gateway.generateStructured).not.toHaveBeenCalled();
  });

  it("releases the quota and saves nothing when the output never matches the schema", async () => {
    const invalid = Object.assign(new Error("bad json from provider"), { code: "INVALID_OUTPUT" });
    const { service, reservation, repository } = setup({ result: invalid });

    await expect(service.generate("user-a", body)).rejects.toMatchObject({
      code: "PROVIDER_UNAVAILABLE",
    });
    expect(reservation.release).toHaveBeenCalledTimes(1);
    expect(repository.rows.size).toBe(0);
  });

  it("numbers the marking guide after the multiple-choice questions", () => {
    expect(buildMarkingGuide(sampleQuiz)).toEqual({
      totalMarks: 4,
      multipleChoice: [
        { number: 1, answer: "A", marks: 1 },
        { number: 2, answer: "B", marks: 1 },
      ],
      shortAnswer: [{ number: 3, modelAnswer: "Rain", marks: 2 }],
    });
  });

  it("keeps each user's quizzes to themselves", async () => {
    const { service } = setup();
    const quiz = await service.generate("user-a", body);

    expect(await service.list("user-b")).toEqual([]);
    await expect(service.get("user-b", quiz.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(service.update("user-b", quiz.id, { title: "x" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(service.remove("user-b", quiz.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await service.list("user-a")).toHaveLength(1);
  });
});
