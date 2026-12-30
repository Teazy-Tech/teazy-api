import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../../core/errors.js";
import { asyncHandler, sendData } from "../../core/http.js";
import type { ResourceKind } from "./resources.schemas.js";
import type {
  CreateResourceInput,
  ResourceImagesInput,
  ResourcesService,
  UpdateResourceInput,
} from "./resources.service.js";

export interface ResourcesController {
  create: RequestHandler;
  images: RequestHandler;
  list: RequestHandler;
  get: RequestHandler;
  update: RequestHandler;
  remove: RequestHandler;
}

function userId(req: Request): string {
  if (req.user === undefined) throw new AppError("UNAUTHENTICATED");
  return req.user.id;
}

function cancelOnClose(res: Response): AbortSignal {
  const abort = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) abort.abort();
  });
  return abort.signal;
}

export function createResourcesController(service: ResourcesService): ResourcesController {
  return {
    create: asyncHandler<Request, Response>(async (req, res) => {
      const input = req.body as CreateResourceInput;
      sendData(res, await service.generate(userId(req), input, cancelOnClose(res)), {
        status: 201,
      });
    }),

    images: asyncHandler<Request, Response>(async (req, res) => {
      const input = req.body as ResourceImagesInput;
      sendData(res, await service.images(userId(req), input, cancelOnClose(res)));
    }),

    list: asyncHandler<Request, Response>(async (req, res) => {
      const { kind } = req.query as { kind?: ResourceKind };
      sendData(res, await service.list(userId(req), kind));
    }),

    get: asyncHandler<Request, Response>(async (req, res) => {
      sendData(res, await service.get(userId(req), String(req.params.id)));
    }),

    update: asyncHandler<Request, Response>(async (req, res) => {
      const input = req.body as UpdateResourceInput;
      sendData(res, await service.update(userId(req), String(req.params.id), input));
    }),

    remove: asyncHandler<Request, Response>(async (req, res) => {
      await service.remove(userId(req), String(req.params.id));
      res.status(204).end();
    }),
  };
}
