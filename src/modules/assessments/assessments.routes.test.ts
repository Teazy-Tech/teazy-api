import { type RequestHandler } from "express";
import { Router } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { buildOpenApiDocument } from "../../openapi/document.js";
import { createModulesRouter } from "../index.js";
import { AppError } from "../../core/errors.js";
import type { AssessmentsService } from "./assessments.service.js";
import { createAssessmentsModule } from "./index.js";

const ID = "6f1c2f9e-7d3b-4f2e-9a43-0c7e7a8b1d10";
const PAGE = "1b4c9a77-2e1f-4c6a-8d0e-5f3a2b1c0d9e";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

const asUser: RequestHandler = (req, _res, next) => {
  req.user = { id: "user-a", claims: {} };
  next();
};

function fakeService() {
  const done = vi.fn(async () => ({}) as never);
  return {
    create: vi.fn(async () => ({}) as never),
    list: vi.fn(async (..._args: [string, { state?: string; limit: number }]) => ({
      items: [],
      nextCursor: "next",
    })),
    get: done,
    remove: vi.fn(async () => undefined),
    addPage: vi.fn(async (..._args: [string, string, { mimeType: string }]) => ({}) as never),
    replacePage: done,
    pageImage: vi.fn(async () => ({ mimeType: "image/jpeg", bytes: JPEG })),
    removePage: vi.fn(async () => undefined),
    confirm: done,
    mark: done,
    updateMarks: vi.fn(async () => ({}) as never),
    approve: done,
    release: vi.fn(async () => ({}) as never),
    setHumanMarks: done,
  };
}

function app(service: ReturnType<typeof fakeService>) {
  const apiRouter = Router();
  apiRouter.use(
    "/assessments",
    createAssessmentsModule({} as never, {
      authenticate: asUser,
      service: service as unknown as AssessmentsService,
    }),
  );
  return createApp({ apiRouter });
}

describe("assessments contract", () => {
  it("publishes every AI-14 operation behind a bearer token", () => {
    const paths = buildOpenApiDocument().paths ?? {};
    const operations = Object.entries(paths)
      .filter(([path]) => path.startsWith("/assessments"))
      .flatMap(([, item]) =>
        Object.values(item as Record<string, { operationId?: string; security?: unknown }>),
      );
    expect(operations.map((op) => op.operationId).sort()).toEqual([
      "addAssessmentPage",
      "approveAssessment",
      "confirmAssessment",
      "createAssessment",
      "deleteAssessment",
      "getAssessment",
      "getAssessmentPageImage",
      "listAssessments",
      "markAssessment",
      "releaseAssessment",
      "removeAssessmentPage",
      "replaceAssessmentPage",
      "setAssessmentHumanMarks",
      "updateAssessmentMarks",
    ]);
    for (const op of operations) expect(op.security).toEqual([{ bearerAuth: [] }]);
  });

  it("documents a 409 on release, so a release without review is a named error", () => {
    const release = buildOpenApiDocument().paths?.["/assessments/{id}/release"]?.post;
    expect(Object.keys(release?.responses ?? {})).toContain("409");
  });
});

describe("assessments routes", () => {
  it("are registered on the modules router and require a bearer token", async () => {
    const database = {} as Parameters<typeof createModulesRouter>[0];
    const res = await request(createApp({ apiRouter: createModulesRouter(database) })).get(
      "/api/v1/assessments",
    );
    expect(res.status).toBe(401);
  });

  it("passes the signed-in user, the id and the uploaded page to the service", async () => {
    const service = fakeService();
    const res = await request(app(service))
      .post(`/api/v1/assessments/${ID}/pages`)
      .attach("file", JPEG, { filename: "p1.jpg", contentType: "image/jpeg" });
    expect(res.status).toBe(202);
    const [userId, id, file] = service.addPage.mock.calls[0]!;
    expect([userId, id, file.mimeType]).toEqual(["user-a", ID, "image/jpeg"]);
  });

  it("answers 202 to marking, for the web to poll", async () => {
    const res = await request(app(fakeService())).post(`/api/v1/assessments/${ID}/mark`);
    expect(res.status).toBe(202);
  });

  it("lists with the state filter and returns meta.nextCursor", async () => {
    const service = fakeService();
    const res = await request(app(service)).get("/api/v1/assessments?state=marked&limit=5");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [], meta: { nextCursor: "next" } });
    expect(service.list.mock.calls[0]![1]).toMatchObject({ state: "marked", limit: 5 });
    expect((await request(app(service)).get("/api/v1/assessments?state=done")).status).toBe(400);
  });

  it("serves a page's file with its own type, cached privately", async () => {
    const res = await request(app(fakeService())).get(
      `/api/v1/assessments/${ID}/pages/${PAGE}/image`,
    );
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("image/jpeg");
    expect(res.headers["cache-control"]).toContain("private");
    expect(Buffer.from(res.body as Buffer)).toEqual(Buffer.from(JPEG));
  });

  it("answers 204 for deletes", async () => {
    const service = fakeService();
    expect((await request(app(service)).delete(`/api/v1/assessments/${ID}`)).status).toBe(204);
    expect(
      (await request(app(service)).delete(`/api/v1/assessments/${ID}/pages/${PAGE}`)).status,
    ).toBe(204);
  });

  it("validates bodies before the controller", async () => {
    const service = fakeService();
    const noReason = await request(app(service))
      .patch(`/api/v1/assessments/${ID}/marks`)
      .send({ changes: [{ questionId: "1a", awarded: 2 }] });
    expect(noReason.status).toBe(400);

    const quarterMark = await request(app(service))
      .patch(`/api/v1/assessments/${ID}/marks`)
      .send({ changes: [{ questionId: "1a", awarded: 2.25, reason: "x" }] });
    expect(quarterMark.status).toBe(400);

    const badId = await request(app(service)).get("/api/v1/assessments/not-a-uuid");
    expect(badId.status).toBe(400);
    expect(service.updateMarks).not.toHaveBeenCalled();
  });

  it("turns a service CONFLICT into 409", async () => {
    const service = fakeService();
    service.release.mockRejectedValueOnce(
      new AppError("CONFLICT", { details: { state: "marked" } }),
    );
    const res = await request(app(service)).post(`/api/v1/assessments/${ID}/release`);
    expect(res.status).toBe(409);
    expect(res.body.error.details).toEqual({ state: "marked" });
  });
});
