import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../../core/errors.js";
import { asyncHandler, sendData } from "../../core/http.js";
import type { AssessmentsService, CreateAssessmentInput } from "./assessments.service.js";
import type { ScriptState } from "./assessments.state.js";

export interface AssessmentsController {
  create: RequestHandler;
  list: RequestHandler;
  get: RequestHandler;
  remove: RequestHandler;
  addPage: RequestHandler;
  replacePage: RequestHandler;
  pageImage: RequestHandler;
  removePage: RequestHandler;
  confirm: RequestHandler;
  mark: RequestHandler;
  updateMarks: RequestHandler;
  approve: RequestHandler;
  release: RequestHandler;
  setHumanMarks: RequestHandler;
}

const MISSING_FILE_MESSAGE = "Attach the page in the `file` field.";

function userId(req: Request): string {
  if (req.user === undefined) throw new AppError("UNAUTHENTICATED");
  return req.user.id;
}

function upload(req: Request) {
  if (req.file === undefined) {
    throw new AppError("VALIDATION_FAILED", {
      message: MISSING_FILE_MESSAGE,
      details: { fields: { file: [MISSING_FILE_MESSAGE] } },
    });
  }
  return { bytes: req.file.buffer, mimeType: req.file.mimetype };
}

/** Thin HTTP layer: one service call per route, then the `{ data }` envelope. */
export function createAssessmentsController(service: AssessmentsService): AssessmentsController {
  const id = (req: Request) => String(req.params.id);
  const pageId = (req: Request) => String(req.params.pageId);
  return {
    create: asyncHandler<Request, Response>(async (req, res) => {
      const body = req.body as CreateAssessmentInput;
      sendData(res, await service.create(userId(req), body), { status: 201 });
    }),
    list: asyncHandler<Request, Response>(async (req, res) => {
      const query = req.query as unknown as {
        state?: ScriptState;
        cursor?: string;
        limit: number;
      };
      const page = await service.list(userId(req), query);
      sendData(res, page.items, { meta: { nextCursor: page.nextCursor } });
    }),
    get: asyncHandler<Request, Response>(async (req, res) => {
      sendData(res, await service.get(userId(req), id(req)));
    }),
    remove: asyncHandler<Request, Response>(async (req, res) => {
      await service.remove(userId(req), id(req));
      res.status(204).end();
    }),
    addPage: asyncHandler<Request, Response>(async (req, res) => {
      const pages = await service.addPage(userId(req), id(req), upload(req));
      sendData(res, pages, { status: 202 });
    }),
    replacePage: asyncHandler<Request, Response>(async (req, res) => {
      const page = await service.replacePage(userId(req), id(req), pageId(req), upload(req));
      sendData(res, page, { status: 202 });
    }),
    pageImage: asyncHandler<Request, Response>(async (req, res) => {
      const image = await service.pageImage(userId(req), id(req), pageId(req));
      res
        .status(200)
        .type(image.mimeType)
        .set("Cache-Control", "private, max-age=31536000, immutable")
        .send(Buffer.from(image.bytes.buffer, image.bytes.byteOffset, image.bytes.byteLength));
    }),
    removePage: asyncHandler<Request, Response>(async (req, res) => {
      await service.removePage(userId(req), id(req), pageId(req));
      res.status(204).end();
    }),
    confirm: asyncHandler<Request, Response>(async (req, res) => {
      const body = req.body as {
        pageOrder: string[];
        corrections?: { pageId: string; text: string }[];
      };
      sendData(res, await service.confirm(userId(req), id(req), body));
    }),
    mark: asyncHandler<Request, Response>(async (req, res) => {
      sendData(res, await service.mark(userId(req), id(req)), { status: 202 });
    }),
    updateMarks: asyncHandler<Request, Response>(async (req, res) => {
      const body = req.body as {
        changes: { questionId: string; awarded: number; reason: string }[];
      };
      sendData(res, await service.updateMarks(userId(req), id(req), body.changes));
    }),
    approve: asyncHandler<Request, Response>(async (req, res) => {
      sendData(res, await service.approve(userId(req), id(req)));
    }),
    release: asyncHandler<Request, Response>(async (req, res) => {
      sendData(res, await service.release(userId(req), id(req)));
    }),
    setHumanMarks: asyncHandler<Request, Response>(async (req, res) => {
      const body = req.body as {
        examiner?: string;
        total: number;
        perQuestion: { questionId: string; awarded: number }[];
      };
      sendData(res, await service.setHumanMarks(userId(req), id(req), body));
    }),
  };
}
