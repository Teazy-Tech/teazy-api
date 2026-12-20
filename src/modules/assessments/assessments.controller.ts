import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../../core/errors.js";
import { asyncHandler, sendData } from "../../core/http.js";
import type { AssessmentsService, CreateAssessmentInput } from "./assessments.service.js";

export interface AssessmentsController {
  create: RequestHandler;
  list: RequestHandler;
  get: RequestHandler;
  remove: RequestHandler;
  addPage: RequestHandler;
  replacePage: RequestHandler;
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

/** Aborts the model calls when the client goes away. */
function abortOnClose(res: Response): AbortSignal {
  const abort = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) abort.abort();
  });
  return abort.signal;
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
      sendData(res, await service.list(userId(req)));
    }),
    get: asyncHandler<Request, Response>(async (req, res) => {
      sendData(res, await service.get(userId(req), id(req)));
    }),
    remove: asyncHandler<Request, Response>(async (req, res) => {
      await service.remove(userId(req), id(req));
      res.status(204).end();
    }),
    addPage: asyncHandler<Request, Response>(async (req, res) => {
      const page = await service.addPage(userId(req), id(req), upload(req), abortOnClose(res));
      sendData(res, page, { status: 201 });
    }),
    replacePage: asyncHandler<Request, Response>(async (req, res) => {
      const page = await service.replacePage(
        userId(req),
        id(req),
        pageId(req),
        upload(req),
        abortOnClose(res),
      );
      sendData(res, page);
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
      sendData(res, await service.mark(userId(req), id(req), abortOnClose(res)));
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
