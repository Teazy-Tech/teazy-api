import { Router, type RequestHandler } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { AppError } from "../../core/errors.js";
import { createWorkspaceController } from "./workspace.controller.js";
import { createWorkspaceRouter } from "./workspace.routes.js";
import type { WorkspacePage, WorkspaceService } from "./workspace.service.js";

const page: WorkspacePage = {
  items: [
    {
      kind: "lesson",
      type: "lesson",
      id: "11111111-1111-4111-8111-111111111111",
      title: "Fractions",
      curriculum: "nigeria-nerdc",
      subject: "Mathematics",
      classLevel: "SS 2",
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    },
    {
      kind: "quiz",
      type: "quiz",
      id: "22222222-2222-4222-8222-222222222222",
      title: "Fractions quiz",
      curriculum: null,
      subject: null,
      classLevel: null,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    },
  ],
  nextCursor: "next-page",
};

const asUser: RequestHandler = (req, _res, next) => {
  req.user = { id: "user-1", claims: {} };
  next();
};

const noUser: RequestHandler = (_req, _res, next) => {
  next(new AppError("UNAUTHENTICATED"));
};

function fakeService(overrides: Partial<WorkspaceService> = {}): WorkspaceService {
  return {
    list: vi.fn(async () => page),
    remove: vi.fn(async () => undefined),
    ...overrides,
  };
}

function buildApp(service: WorkspaceService, authenticate: RequestHandler = asUser) {
  const controller = createWorkspaceController(service);
  const router = Router();
  router.use("/workspace", createWorkspaceRouter({ controller, authenticate }));

  return createApp({ apiRouter: router });
}

describe("workspace routes", () => {
  it("returns the mixed list with a next cursor", async () => {
    const res = await request(buildApp(fakeService())).get("/api/v1/workspace");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: page.items, meta: { nextCursor: "next-page" } });
  });

  it("maps the validated query and defaults the limit", async () => {
    const service = fakeService();

    const res = await request(buildApp(service)).get(
      "/api/v1/workspace?kind=lesson&q=fraction&curriculum=nigeria-nerdc&class=SS%202&subject=Mathematics",
    );

    expect(res.status).toBe(200);
    expect(service.list).toHaveBeenCalledWith(
      { userId: "user-1" },
      {
        kind: "lesson",
        q: "fraction",
        curriculum: "nigeria-nerdc",
        subject: "Mathematics",
        classLevel: "SS 2",
        limit: 20,
      },
    );
  });

  it("returns 400 for an unknown kind without calling the service", async () => {
    const service = fakeService();

    const res = await request(buildApp(service)).get("/api/v1/workspace?kind=unknown");

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(service.list).not.toHaveBeenCalled();
  });

  it("accepts video as a kind filter", async () => {
    const service = fakeService();

    const res = await request(buildApp(service)).get("/api/v1/workspace?kind=video");

    expect(res.status).toBe(200);
    expect(service.list).toHaveBeenCalledWith(
      { userId: "user-1" },
      expect.objectContaining({ kind: "video" }),
    );
  });

  it("deletes a video by its non-UUID job id", async () => {
    const service = fakeService();

    const res = await request(buildApp(service)).delete("/api/v1/workspace/video/job-123");

    expect(res.status).toBe(204);
    expect(service.remove).toHaveBeenCalledWith({ userId: "user-1" }, "video", "job-123");
  });

  it("deletes one item by kind and id", async () => {
    const service = fakeService();

    const res = await request(buildApp(service)).delete(
      "/api/v1/workspace/lesson/11111111-1111-4111-8111-111111111111",
    );

    expect(res.status).toBe(204);
    expect(service.remove).toHaveBeenCalledWith(
      { userId: "user-1" },
      "lesson",
      "11111111-1111-4111-8111-111111111111",
    );
  });

  it("returns 400 for a malformed item id", async () => {
    const service = fakeService();

    const res = await request(buildApp(service)).delete("/api/v1/workspace/lesson/not-a-uuid");

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(service.remove).not.toHaveBeenCalled();
  });

  it("returns 401 without a token", async () => {
    const res = await request(buildApp(fakeService(), noUser)).get("/api/v1/workspace");

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });
});
