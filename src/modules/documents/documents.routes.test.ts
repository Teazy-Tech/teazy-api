import { Router, type RequestHandler } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { AppError } from "../../core/errors.js";
import { err, ok } from "../../core/result.js";
import { buildOpenApiDocument } from "../../openapi/document.js";
import { createModulesRouter } from "../index.js";
import { DocumentTextResponseSchema } from "./documents.schemas.js";
import type { DocumentsService, ReadyDocument } from "./documents.service.js";
import { createDocumentsModule } from "./index.js";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const jpeg = { filename: "page.jpg", contentType: "image/jpeg" };

const ready: ReadyDocument = {
  status: "ready",
  text: "Synthetic answer one.",
  mimeType: "image/jpeg",
  characters: 21,
  pageCount: 1,
};

const asUser: RequestHandler = (req, _res, next) => {
  req.user = { id: "user-a", claims: {} };
  next();
};

function fakeService(readDocument: DocumentsService["readDocument"] = async () => ok(ready)) {
  return { readDocument: vi.fn(readDocument) };
}

function buildApp(service: DocumentsService, maxUploadBytes?: number) {
  const apiRouter = Router();
  apiRouter.use(
    "/documents",
    createDocumentsModule({ service, authenticate: asUser, maxUploadBytes }),
  );
  return createApp({ apiRouter });
}

const post = (app: ReturnType<typeof buildApp>) => request(app).post("/api/v1/documents/ocr");

describe("documents contract", () => {
  it("publishes POST /documents/ocr as a bearer-auth multipart upload", () => {
    const operation = buildOpenApiDocument().paths?.["/documents/ocr"]?.post;
    const body = operation?.requestBody;
    expect(operation?.operationId).toBe("readDocumentText");
    expect(operation?.security).toEqual([{ bearerAuth: [] }]);
    expect(Object.keys(body !== undefined && "content" in body ? body.content : {})).toEqual([
      "multipart/form-data",
    ]);
    expect(Object.keys(operation?.responses ?? {})).toEqual(["200", "400", "401", "422", "503"]);
  });

  it("only allows status ready in a success response", () => {
    const parsed = DocumentTextResponseSchema.safeParse({
      data: { ...ready, status: "unreadable" },
    });
    expect(parsed.success).toBe(false);
  });
});

describe("POST /api/v1/documents/ocr", () => {
  it("is registered on the modules router and requires a bearer token", async () => {
    // No query runs before authentication rejects the request, so no database is needed.
    const database = {} as Parameters<typeof createModulesRouter>[0];
    const res = await request(createApp({ apiRouter: createModulesRouter(database) }))
      .post("/api/v1/documents/ocr")
      .attach("file", JPEG, jpeg);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("passes the signed-in user and the uploaded bytes to the service", async () => {
    const service = fakeService();
    const res = await post(buildApp(service)).attach("file", JPEG, jpeg);

    expect(res.status).toBe(200);
    expect(DocumentTextResponseSchema.safeParse(res.body).success).toBe(true);
    expect(res.body).toEqual({ data: ready });
    const [userId, upload] = service.readDocument.mock.calls[0]!;
    expect(userId).toBe("user-a");
    expect(upload.mimeType).toBe("image/jpeg");
    expect(Buffer.from(upload.bytes)).toEqual(JPEG);
  });

  it("returns 422 UNREADABLE_UPLOAD with no data when the service cannot read it", async () => {
    const service = fakeService(async () =>
      err(new AppError("UNREADABLE_UPLOAD", { details: { reason: "NO_READABLE_TEXT" } })),
    );
    const res = await post(buildApp(service)).attach("file", JPEG, jpeg);

    expect(res.status).toBe(422);
    expect(res.body.data).toBeUndefined();
    expect(res.body.error).toMatchObject({
      code: "UNREADABLE_UPLOAD",
      details: { reason: "NO_READABLE_TEXT" },
    });
  });

  it("returns 400 when no file is attached", async () => {
    const service = fakeService();
    const res = await post(buildApp(service)).field("note", "no file");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.details.fields.file).toHaveLength(1);
    expect(service.readDocument).not.toHaveBeenCalled();
  });

  it("returns 400 for a file over the size limit", async () => {
    const service = fakeService();
    const res = await post(buildApp(service, 4)).attach("file", JPEG, jpeg);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(service.readDocument).not.toHaveBeenCalled();
  });

  it("returns 400 for a file in the wrong field", async () => {
    const res = await post(buildApp(fakeService())).attach("image", JPEG, jpeg);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("returns 400 for more than one file", async () => {
    const res = await post(buildApp(fakeService()))
      .attach("file", JPEG, jpeg)
      .attach("file", JPEG, jpeg);
    expect(res.status).toBe(400);
  });

  it("returns 503 PROVIDER_UNAVAILABLE without leaking the cause", async () => {
    const service = fakeService(async () =>
      err(new AppError("PROVIDER_UNAVAILABLE", { cause: new Error("gemini secret detail") })),
    );
    const res = await post(buildApp(service)).attach("file", JPEG, jpeg);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("PROVIDER_UNAVAILABLE");
    expect(JSON.stringify(res.body)).not.toContain("secret");
  });
});
