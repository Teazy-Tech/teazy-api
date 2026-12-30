import { randomUUID } from "node:crypto";
import { Router, type RequestHandler } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { createLessonsModule } from "./index.js";
import type { LessonEditRecord, LessonRow, NewLesson } from "./lessons.repository.js";
import { createLessonsController } from "./lessons.controller.js";
import { createLessonsRouter } from "./lessons.routes.js";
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

const asUser =
  (id: string): RequestHandler =>
  (req, _res, next) => {
    req.user = { id, claims: {} };
    next();
  };

function appFor(userId: string, deps: Partial<Deps> & { repository: Deps["repository"] }) {
  const service = createLessonsService({
    gateway: streamingGateway(["# Water ", "cycle"]) as unknown as Deps["gateway"],
    imageGateway: { generateImages: async () => ["data:image/png;base64,QQ==", null, null] },
    ...deps,
  });
  const router = Router();
  router.use(
    "/lessons",
    createLessonsRouter({
      controller: createLessonsController(service),
      authenticate: asUser(userId),
    }),
  );
  return createApp({ apiRouter: router });
}

function parseEvents(text: string) {
  return text
    .trim()
    .split("\n\n")
    .map((block) => {
      const [eventLine, dataLine] = block.split("\n");
      return {
        event: eventLine?.replace("event: ", ""),
        data: JSON.parse(dataLine?.replace("data: ", "") ?? "null"),
      };
    });
}

describe("lessons routes", () => {
  it("streams delta events, then a done event with the saved lesson", async () => {
    const repository = memoryRepository();
    const res = await request(
      appFor("user-a", { repository: repository as unknown as Deps["repository"] }),
    )
      .post("/api/v1/lessons")
      .send(classroom);

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/event-stream");
    const events = parseEvents(res.text);
    expect(events.slice(0, 2)).toEqual([
      { event: "delta", data: { text: "# Water " } },
      { event: "delta", data: { text: "cycle" } },
    ]);
    expect(events[2]).toMatchObject({
      event: "done",
      data: { data: { content: "# Water cycle" } },
    });
  });

  it("answers 429 as JSON when the allowance is used up", async () => {
    const res = await request(
      appFor("user-a", {
        repository: memoryRepository() as unknown as Deps["repository"],
        quota: quotaSpy(false).quota,
      }),
    )
      .post("/api/v1/lessons")
      .send(classroom);

    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("QUOTA_EXCEEDED");
  });

  it("sends an error event when the model fails after text has gone out", async () => {
    const gateway = {
      stream: vi.fn(async (_t: string, _r: unknown, options: { onText: (t: string) => void }) => {
        options.onText("Half");
        throw new Error("dropped");
      }),
    };
    const res = await request(
      appFor("user-a", {
        repository: memoryRepository() as unknown as Deps["repository"],
        gateway: gateway as unknown as Deps["gateway"],
      }),
    )
      .post("/api/v1/lessons")
      .send(classroom);

    const events = parseEvents(res.text);
    expect(events.at(-1)).toMatchObject({
      event: "error",
      data: { error: { code: "PROVIDER_UNAVAILABLE" } },
    });
  });

  it("rejects a classroom lesson without a class level", async () => {
    const res = await request(
      appFor("user-a", { repository: memoryRepository() as unknown as Deps["repository"] }),
    )
      .post("/api/v1/lessons")
      .send({ ...classroom, classLevel: undefined });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("reads, edits, makes images for and deletes the user's own lesson only", async () => {
    const repository = memoryRepository();
    const repo = repository as unknown as Deps["repository"];
    const lesson = await repository.insert("user-a", {
      title: "Water",
      curriculum: "Nigeria (NERDC)",
      subject: "Basic Science",
      classLevel: "JSS 1",
      topic: "The water cycle",
      language: "English",
      content: "AI text",
    });
    const owner = appFor("user-a", { repository: repo });
    const other = appFor("user-b", { repository: repo });
    const path = `/api/v1/lessons/${lesson.id}`;

    expect((await request(other).get(path)).status).toBe(404);
    expect((await request(other).patch(path).send({ content: "x" })).status).toBe(404);
    expect((await request(other).post(`${path}/images`)).status).toBe(404);
    expect((await request(other).delete(path)).status).toBe(404);

    expect((await request(owner).get(path)).body.data.content).toBe("AI text");
    const edited = await request(owner).patch(path).send({ content: "Teacher text" });
    expect(edited.body.data.content).toBe("Teacher text");
    const images = await request(owner).post(`${path}/images`);
    expect(images.body.data.images).toHaveLength(3);
    expect((await request(owner).delete(path)).status).toBe(204);
    expect((await request(owner).get(path)).status).toBe(404);
  });

  it("rejects an empty edit and a bad id", async () => {
    const app = appFor("user-a", {
      repository: memoryRepository() as unknown as Deps["repository"],
    });
    expect((await request(app).patch(`/api/v1/lessons/${randomUUID()}`).send({})).status).toBe(400);
    expect((await request(app).get("/api/v1/lessons/not-a-uuid")).status).toBe(400);
  });

  it("needs a token through the module's default chain", async () => {
    const router = Router();
    router.use(
      "/lessons",
      createLessonsModule({} as never, {
        gateway: streamingGateway([]) as never,
        imageGateway: { generateImages: async () => [] },
      }),
    );
    const res = await request(createApp({ apiRouter: router })).get(
      `/api/v1/lessons/${randomUUID()}`,
    );
    expect(res.status).toBe(401);
  });
});
