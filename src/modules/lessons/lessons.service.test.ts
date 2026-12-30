import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { LessonEditRecord, LessonRow, NewLesson } from "./lessons.repository.js";
import { createLessonsService, type LessonsServiceDeps } from "./lessons.service.js";

type Deps = LessonsServiceDeps;
type StreamResult = Awaited<ReturnType<Deps["gateway"]["stream"]>>;

function memoryRepository() {
  const rows = new Map<string, LessonRow & { edits: LessonEditRecord[] }>();
  const repo = {
    rows,
    async insert(userId: string, lesson: NewLesson) {
      const now = new Date("2026-12-14T09:00:00Z");
      const row = {
        ...lesson,
        id: randomUUID(),
        userId,
        createdAt: now,
        updatedAt: now,
        edits: [],
      };
      rows.set(row.id, row);
      return row;
    },
    async find(userId: string, id: string) {
      const row = rows.get(id);
      return row && row.userId === userId ? row : undefined;
    },
    async countEdits(userId: string, id: string) {
      return (await repo.find(userId, id))?.edits.length ?? 0;
    },
    async update(
      userId: string,
      id: string,
      patch: { title?: string; content?: string },
      edit?: LessonEditRecord,
    ) {
      const row = await repo.find(userId, id);
      if (!row) return undefined;
      Object.assign(row, patch);
      if (edit) row.edits.push(edit);
      return row;
    },
    async listEdits() {
      return [];
    },
    async remove(userId: string, id: string) {
      const row = await repo.find(userId, id);
      return row ? rows.delete(id) : false;
    },
  };
  return repo;
}

function streamingGateway(pieces: string[] | Error) {
  return {
    stream: vi.fn(
      async (_task: string, _request: unknown, options: { onText: (t: string) => void }) => {
        if (pieces instanceof Error) throw pieces;
        for (const piece of pieces) options.onText(piece);
        return { text: pieces.join("") } as StreamResult;
      },
    ),
  };
}

function quotaSpy(allowed = true) {
  const reservation = {
    commit: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
  };
  return {
    reservation,
    quota: { reserve: vi.fn(async () => (allowed ? reservation : null)) },
  };
}

const classroom = {
  environment: "classroom" as const,
  curriculum: "Nigeria (NERDC)",
  subject: "Basic Science",
  classLevel: "JSS 1",
  topic: "The water cycle",
  language: "English",
};

const noImages = { generateImages: vi.fn(async () => [null, null, null]) };

function setup(options: { pieces?: string[] | Error; allowed?: boolean } = {}) {
  const repository = memoryRepository();
  const gateway = streamingGateway(options.pieces ?? ["# Water ", "cycle"]);
  const { quota, reservation } = quotaSpy(options.allowed ?? true);
  const service = createLessonsService({
    repository: repository as unknown as Deps["repository"],
    gateway: gateway as unknown as Deps["gateway"],
    imageGateway: noImages,
    quota,
  });
  return { service, repository, gateway, quota, reservation };
}

describe("lessons service", () => {
  it("streams, saves the lesson for the user and commits the quota", async () => {
    const { service, repository, reservation, quota } = setup();
    const pieces: string[] = [];

    const lesson = await service.generate("user-a", classroom, {
      onText: (text) => pieces.push(text),
    });

    expect(pieces).toEqual(["# Water ", "cycle"]);
    expect(lesson).toMatchObject({
      title: "Basic Science: The water cycle",
      content: "# Water cycle",
      classLevel: "JSS 1",
    });
    expect(repository.rows.get(lesson.id)?.userId).toBe("user-a");
    expect(quota.reserve).toHaveBeenCalledWith("user-a", "lesson");
    expect(reservation.commit).toHaveBeenCalledTimes(1);
    expect(reservation.release).not.toHaveBeenCalled();
  });

  it("refuses with QUOTA_EXCEEDED before calling the model", async () => {
    const { service, gateway } = setup({ allowed: false });

    await expect(
      service.generate("user-a", classroom, { onText: () => undefined }),
    ).rejects.toMatchObject({
      code: "QUOTA_EXCEEDED",
    });
    expect(gateway.stream).not.toHaveBeenCalled();
  });

  it("gives the allowance back and hides provider detail when generation fails", async () => {
    const { service, reservation, repository } = setup({
      pieces: new Error("provider said secret things"),
    });

    const failure = service.generate("user-a", classroom, { onText: () => undefined });

    await expect(failure).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
    await expect(failure).rejects.not.toMatchObject({ message: expect.stringContaining("secret") });
    expect(reservation.release).toHaveBeenCalledTimes(1);
    expect(reservation.commit).not.toHaveBeenCalled();
    expect(repository.rows.size).toBe(0);
  });

  it("records the first teacher edit against the AI text, later ones against the teacher's", async () => {
    const { service, repository } = setup();
    const lesson = await service.generate("user-a", classroom, { onText: () => undefined });

    await service.update("user-a", lesson.id, { content: "# Water cycle\nRain falls." });
    await service.update("user-a", lesson.id, { content: "# Water cycle\nRain and snow fall." });
    await service.update("user-a", lesson.id, { title: "Renamed" });

    const edits = repository.rows.get(lesson.id)?.edits ?? [];
    expect(edits.map((edit) => edit.beforeSource)).toEqual(["ai", "teacher"]);
    expect(edits[0]).toMatchObject({ insertedLines: 1, deletedLines: 0 });
    expect(repository.rows.get(lesson.id)?.title).toBe("Renamed");
  });

  it("returns NOT_FOUND for another user's lesson on every route", async () => {
    const { service } = setup();
    const lesson = await service.generate("user-a", classroom, { onText: () => undefined });

    await expect(service.get("user-b", lesson.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(service.update("user-b", lesson.id, { title: "x" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(service.remove("user-b", lesson.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(service.images("user-b", lesson.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(service.get("user-a", lesson.id)).resolves.toMatchObject({ id: lesson.id });
  });

  it("returns lesson images, and 503 when none could be made", async () => {
    const repository = memoryRepository();
    const imageGateway = {
      generateImages: vi.fn(async () => ["data:image/png;base64,QQ==", null, null]),
    };
    const service = createLessonsService({
      repository: repository as unknown as Deps["repository"],
      gateway: streamingGateway(["text"]) as unknown as Deps["gateway"],
      imageGateway,
    });
    const lesson = await service.generate("user-a", classroom, { onText: () => undefined });

    await expect(service.images("user-a", lesson.id)).resolves.toEqual({
      images: ["data:image/png;base64,QQ==", null, null],
    });
    expect(imageGateway.generateImages).toHaveBeenCalledWith("lesson-images", expect.any(Array), {
      signal: undefined,
    });

    imageGateway.generateImages.mockResolvedValueOnce([null, null, null]);
    await expect(service.images("user-a", lesson.id)).rejects.toMatchObject({
      code: "PROVIDER_UNAVAILABLE",
    });
  });
});
