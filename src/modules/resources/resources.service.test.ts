import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { NewResource, ResourceRow } from "./resources.repository.js";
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

function setup(options: { allowed?: boolean; images?: Array<string | null> } = {}) {
  const repository = memoryRepository();
  const gateway = structuredGateway();
  const { quota, reservation } = quotaSpy(options.allowed ?? true);
  const imageGateway = {
    generateImages: vi.fn(async () => options.images ?? ["data:image/png;base64,QQ=="]),
  };
  const service = createResourcesService({
    repository: repository as unknown as Deps["repository"],
    gateway: gateway as unknown as Deps["gateway"],
    imageGateway,
    quota,
  });
  return { service, repository, gateway, quota, reservation, imageGateway };
}

const input = {
  topic: "The water cycle",
  subject: "Basic Science",
  level: "JSS 1",
  audience: "k12" as const,
};

describe("resources service", () => {
  it("generates a worksheet with the worksheet repair and counts it against the worksheet allowance", async () => {
    const { service, gateway, quota, reservation } = setup();

    const resource = await service.generate("user-a", { ...input, kind: "worksheet" });

    expect(gateway.generateStructured).toHaveBeenCalledWith(
      "resource-worksheet",
      expect.anything(),
      expect.objectContaining({ messages: expect.any(Array) }),
      expect.objectContaining({
        repair: expect.any(Function),
        promptVersion: "v1",
        userId: "user-a",
      }),
    );
    expect(resource).toMatchObject({
      kind: "worksheet",
      title: "The water cycle",
      content: worksheet,
      metadata: {
        topic: "The water cycle",
        subject: "Basic Science",
        level: "JSS 1",
        audience: "k12",
      },
    });
    expect(quota.reserve).toHaveBeenCalledWith("user-a", "worksheet");
    expect(reservation.commit).toHaveBeenCalledTimes(1);
  });

  it("counts slides against the slides allowance and rubrics against none", async () => {
    const { service, quota } = setup();

    await service.generate("user-a", { ...input, kind: "slides" });
    const made = await service.generate("user-a", { ...input, kind: "rubric" });

    expect(quota.reserve.mock.calls).toEqual([["user-a", "slides"]]);
    expect(made.content).toEqual(rubric);
  });

  it("refuses a worksheet with QUOTA_EXCEEDED but still makes a rubric", async () => {
    const { service, gateway } = setup({ allowed: false });

    await expect(service.generate("user-a", { ...input, kind: "worksheet" })).rejects.toMatchObject(
      {
        code: "QUOTA_EXCEEDED",
      },
    );
    expect(gateway.generateStructured).not.toHaveBeenCalled();
    await expect(service.generate("user-a", { ...input, kind: "rubric" })).resolves.toMatchObject({
      kind: "rubric",
    });
  });

  it("releases the allowance and saves nothing when generation fails", async () => {
    const { service, gateway, reservation, repository } = setup();
    gateway.generateStructured.mockRejectedValueOnce(
      Object.assign(new Error("bad output"), { code: "INVALID_OUTPUT" }),
    );

    await expect(service.generate("user-a", { ...input, kind: "slides" })).rejects.toMatchObject({
      code: "PROVIDER_UNAVAILABLE",
    });
    expect(reservation.release).toHaveBeenCalledTimes(1);
    expect(repository.rows.size).toBe(0);
  });

  it("validates edited content against the resource's kind", async () => {
    const { service } = setup();
    const resource = await service.generate("user-a", { ...input, kind: "rubric" });

    await expect(service.update("user-a", resource.id, { content: slides })).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
    const edited = { ...rubric, title: "Poster rubric" };
    await expect(service.update("user-a", resource.id, { content: edited })).resolves.toMatchObject(
      {
        content: edited,
      },
    );
  });

  it("builds slide image prompts with the topic and style, and 503s when none are made", async () => {
    const { service, imageGateway } = setup();

    await service.images("user-a", {
      prompts: ["Sun over a lake"],
      topic: "The water cycle",
      style: "worksheet",
    });

    const prompts = imageGateway.generateImages.mock.calls[0] as unknown as [string, string[]];
    expect(prompts[0]).toBe("slide-images");
    expect(prompts[1][0]).toMatch(
      /^Sun over a lake\. Topic: The water cycle\. Simple black-and-white/,
    );

    imageGateway.generateImages.mockResolvedValueOnce([null]);
    await expect(
      service.images("user-a", { prompts: ["x"], topic: "y", style: "slides" }),
    ).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
  });

  it("keeps each user's resources to themselves", async () => {
    const { service } = setup();
    const resource = await service.generate("user-a", { ...input, kind: "slides" });

    expect(await service.list("user-b")).toEqual([]);
    await expect(service.get("user-b", resource.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(service.update("user-b", resource.id, { title: "x" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(service.remove("user-b", resource.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(await service.list("user-a", "slides")).toHaveLength(1);
    expect(await service.list("user-a", "rubric")).toHaveLength(0);
  });
});
