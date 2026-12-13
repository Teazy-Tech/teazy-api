import { randomUUID } from "node:crypto";
import { Router, type RequestHandler } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { createResourcesController } from "./resources.controller.js";
import type { NewResource, ResourceRow } from "./resources.repository.js";
import { createResourcesRouter } from "./resources.routes.js";
import { createResourcesService, type ResourcesServiceDeps } from "./resources.service.js";

type Deps = ResourcesServiceDeps;

const worksheet = {
  title: "The water cycle",
  subject: "Basic Science",
  level: "JSS 1",
  topic: "The water cycle",
  ageBand: "secondary" as const,
  instructions: "Answer all questions.",
  totalMarks: 3,
  sections: [
    {
      heading: "Section A",
      instructions: "Choose the right answer.",
      format: "mcq" as const,
      questions: [
        {
          prompt: "What makes water evaporate?",
          marks: 1,
          lines: 0,
          options: ["Heat", "Salt", "Sand"],
          left: [],
          right: [],
          items: [],
          labels: [],
          tableHeaders: [],
          tableRows: [],
          imagePrompt: "",
          answer: "Heat",
        },
      ],
    },
    {
      heading: "Section B",
      instructions: "Answer briefly.",
      format: "short" as const,
      questions: [
        {
          prompt: "Name one form of precipitation.",
          marks: 2,
          lines: 2,
          options: [],
          left: [],
          right: [],
          items: [],
          labels: [],
          tableHeaders: [],
          tableRows: [],
          imagePrompt: "",
          answer: "Rain",
        },
      ],
    },
  ],
};
const slides = {
  title: "The water cycle",
  subtitle: "How water moves",
  slides: [
    {
      title: "Evaporation",
      bullets: ["The sun heats water"],
      notes: "Ask for examples.",
      imagePrompt: "Sun over a lake",
    },
  ],
};
const rubric = {
  title: "Water cycle poster",
  levels: ["Excellent", "Good", "Fair", "Needs improvement"],
  criteria: [{ name: "Accuracy", weight: 100, descriptors: ["a", "b", "c", "d"] }],
};

function memoryRepository() {
  const rows = new Map<string, ResourceRow>();
  const repo = {
    rows,
    async insert(userId: string, resource: NewResource) {
      const now = new Date("2026-12-14T09:00:00Z");
      const row = {
        ...resource,
        id: randomUUID(),
        userId,
        storagePath: null,
        createdAt: now,
        updatedAt: now,
      };
      rows.set(row.id, row);
      return row;
    },
    async list(userId: string, kind?: string) {
      return [...rows.values()].filter(
        (row) => row.userId === userId && (kind === undefined || row.kind === kind),
      );
    },
    async find(userId: string, id: string) {
      const row = rows.get(id);
      return row && row.userId === userId ? row : undefined;
    },
    async update(userId: string, id: string, patch: { title?: string; content?: string }) {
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

function structuredGateway() {
  return {
    generateStructured: vi.fn(async (task: string) => {
      const data =
        task === "resource-worksheet" ? worksheet : task === "resource-slides" ? slides : rubric;
      return { data, result: {}, retried: false };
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
  const service = createResourcesService({
    repository: repository as unknown as Deps["repository"],
    gateway: structuredGateway() as unknown as Deps["gateway"],
    imageGateway: {
      generateImages: async (_task, prompts) => prompts.map(() => "data:image/png;base64,QQ=="),
    },
    ...extra,
  });
  const router = Router();
  router.use(
    "/resources",
    createResourcesRouter({
      controller: createResourcesController(service),
      authenticate: asUser(userId),
    }),
  );
  return createApp({ apiRouter: router });
}

describe("resources routes", () => {
  it("creates each kind with 201 and filters the list by kind", async () => {
    const repository = memoryRepository();
    const app = appFor("user-a", repository);
    for (const kind of ["worksheet", "slides", "rubric"]) {
      const res = await request(app)
        .post("/api/v1/resources")
        .send({ kind, topic: "The water cycle" });
      expect(res.status).toBe(201);
      expect(res.body.data.kind).toBe(kind);
    }
    expect((await request(app).get("/api/v1/resources")).body.data).toHaveLength(3);
    expect((await request(app).get("/api/v1/resources?kind=slides")).body.data).toHaveLength(1);
    expect((await request(app).get("/api/v1/resources?kind=video")).status).toBe(400);
  });

  it("answers 429 for a worksheet when the allowance is used up", async () => {
    const res = await request(
      appFor("user-a", memoryRepository(), { quota: quotaSpy(false).quota }),
    )
      .post("/api/v1/resources")
      .send({ kind: "worksheet", topic: "Fractions" });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("QUOTA_EXCEEDED");
  });

  it("returns one image per prompt", async () => {
    const res = await request(appFor("user-a", memoryRepository()))
      .post("/api/v1/resources/images")
      .send({ prompts: ["Sun over a lake", "Rain clouds"], topic: "The water cycle" });
    expect(res.status).toBe(200);
    expect(res.body.data.images).toHaveLength(2);
  });

  it("rejects an unknown kind and too many image prompts", async () => {
    const app = appFor("user-a", memoryRepository());
    expect(
      (await request(app).post("/api/v1/resources").send({ kind: "video", topic: "x" })).status,
    ).toBe(400);
    const prompts = Array.from({ length: 15 }, () => "p");
    expect(
      (await request(app).post("/api/v1/resources/images").send({ prompts, topic: "x" })).status,
    ).toBe(400);
  });

  it("edits, reads and deletes the owner's resource and hides it from others", async () => {
    const repository = memoryRepository();
    const owner = appFor("user-a", repository);
    const other = appFor("user-b", repository);
    const id = (
      await request(owner).post("/api/v1/resources").send({ kind: "rubric", topic: "Posters" })
    ).body.data.id as string;
    const path = `/api/v1/resources/${id}`;

    expect((await request(other).get(path)).status).toBe(404);
    expect((await request(other).patch(path).send({ title: "x" })).status).toBe(404);
    expect((await request(other).delete(path)).status).toBe(404);

    expect(
      (
        await request(owner)
          .patch(path)
          .send({ content: { title: "no criteria" } })
      ).status,
    ).toBe(400);
    const renamed = await request(owner).patch(path).send({ title: "Poster rubric" });
    expect(renamed.body.data.title).toBe("Poster rubric");
    expect((await request(owner).delete(path)).status).toBe(204);
    expect((await request(owner).get(path)).status).toBe(404);
    expect((await request(owner).get(`/api/v1/resources/${randomUUID()}`)).status).toBe(404);
  });
});
