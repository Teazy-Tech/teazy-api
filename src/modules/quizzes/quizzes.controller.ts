import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../../core/errors.js";
import { asyncHandler, sendData } from "../../core/http.js";
import type { CreateQuizInput, QuizzesService, UpdateQuizInput } from "./quizzes.service.js";

export interface QuizzesController {
  create: RequestHandler;
  list: RequestHandler;
  get: RequestHandler;
  update: RequestHandler;
  remove: RequestHandler;
}

function userId(req: Request): string {
  if (req.user === undefined) throw new AppError("UNAUTHENTICATED");
  return req.user.id;
}

export function createQuizzesController(service: QuizzesService): QuizzesController {
  return {
    create: asyncHandler<Request, Response>(async (req, res) => {
      const abort = new AbortController();
      res.on("close", () => {
        if (!res.writableEnded) abort.abort();
      });
      const quiz = await service.generate(userId(req), req.body as CreateQuizInput, abort.signal);
      sendData(res, quiz, { status: 201 });
    }),

    list: asyncHandler<Request, Response>(async (req, res) => {
      sendData(res, await service.list(userId(req)));
    }),

    get: asyncHandler<Request, Response>(async (req, res) => {
      sendData(res, await service.get(userId(req), String(req.params.id)));
    }),

    update: asyncHandler<Request, Response>(async (req, res) => {
      const input = req.body as UpdateQuizInput;
      sendData(res, await service.update(userId(req), String(req.params.id), input));
    }),

    remove: asyncHandler<Request, Response>(async (req, res) => {
      await service.remove(userId(req), String(req.params.id));
      res.status(204).end();
    }),
  };
}
