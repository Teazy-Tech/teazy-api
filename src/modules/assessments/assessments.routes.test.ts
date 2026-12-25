import { type RequestHandler } from "express";
import { Router } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { buildOpenApiDocument } from "../../openapi/document.js";
import { createModulesRouter } from "../index.js";
import { createAssessmentsModule } from "./index.js";

const ID = "6f1c2f9e-7d3b-4f2e-9a43-0c7e7a8b1d10";
const PAGE = "1b4c9a77-2e1f-4c6a-8d0e-5f3a2b1c0d9e";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

const asUser: RequestHandler = (req, _res, next) => {
  req.user = { id: "user-a", claims: {} };
  next();
};

function app() {
  const apiRouter = Router();
  apiRouter.use("/assessments", createAssessmentsModule({ authenticate: asUser }));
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

  it("answers page uploads and marking with 202, for the web to poll", () => {
    const paths = buildOpenApiDocument().paths ?? {};
    const codes = (path: string, method: "post" | "put") =>
      Object.keys(
        (paths[path] as Record<string, { responses?: object }> | undefined)?.[method]?.responses ??
          {},
      );
    expect(codes("/assessments/{id}/pages", "post")).toContain("202");
    expect(codes("/assessments/{id}/pages/{pageId}", "put")).toContain("202");
    expect(codes("/assessments/{id}/mark", "post")).toContain("202");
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

  it.each([
    ["post", "/api/v1/assessments", { subject: "Maths", classLevel: "JSS 2" }],
    ["get", "/api/v1/assessments", undefined],
    ["get", `/api/v1/assessments/${ID}`, undefined],
    ["get", `/api/v1/assessments?state=marked&limit=50`, undefined],
    ["get", `/api/v1/assessments/${ID}/pages/${PAGE}/image`, undefined],
    ["post", `/api/v1/assessments/${ID}/confirm`, { pageOrder: [PAGE] }],
    ["post", `/api/v1/assessments/${ID}/mark`, undefined],
    [
      "patch",
      `/api/v1/assessments/${ID}/marks`,
      { changes: [{ questionId: "1a", awarded: 2, reason: "Method marks" }] },
    ],
    ["post", `/api/v1/assessments/${ID}/release`, undefined],
  ] as const)("%s %s answers 501 for now", async (method, path, body) => {
    const call = request(app())[method](path);
    const res = await (body === undefined ? call : call.send(body));
    expect(res.status).toBe(501);
    expect(res.body.error.code).toBe("NOT_IMPLEMENTED");
  });

  it("accepts a page upload as multipart and answers 501", async () => {
    const res = await request(app())
      .post(`/api/v1/assessments/${ID}/pages`)
      .attach("file", JPEG, { filename: "p1.jpg", contentType: "image/jpeg" });
    expect(res.status).toBe(501);
  });

  it("validates bodies before the controller", async () => {
    const noReason = await request(app())
      .patch(`/api/v1/assessments/${ID}/marks`)
      .send({ changes: [{ questionId: "1a", awarded: 2 }] });
    expect(noReason.status).toBe(400);

    const quarterMark = await request(app())
      .patch(`/api/v1/assessments/${ID}/marks`)
      .send({ changes: [{ questionId: "1a", awarded: 2.25, reason: "x" }] });
    expect(quarterMark.status).toBe(400);

    const badId = await request(app()).get("/api/v1/assessments/not-a-uuid");
    expect(badId.status).toBe(400);

    const badState = await request(app()).get("/api/v1/assessments?state=finished");
    expect(badState.status).toBe(400);

    const badLimit = await request(app()).get("/api/v1/assessments?limit=500");
    expect(badLimit.status).toBe(400);
  });
});
