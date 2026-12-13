import type { Request, RequestHandler, Response } from "express";
import { AppError, isAppError } from "../../core/errors.js";
import { asyncHandler, sendData, toErrorBody } from "../../core/http.js";
import type { CreateLessonInput, LessonsService, UpdateLessonInput } from "./lessons.service.js";

export interface LessonsController {
  create: RequestHandler;
  get: RequestHandler;
  update: RequestHandler;
  remove: RequestHandler;
  images: RequestHandler;
}

function userId(req: Request): string {
  if (req.user === undefined) throw new AppError("UNAUTHENTICATED");
  return req.user.id;
}

function writeEvent(res: Response, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/**
 * Thin HTTP layer. `create` opens the event stream when the first text
 * arrives, so a quota or provider error before that is a normal JSON error.
 */
export function createLessonsController(service: LessonsService): LessonsController {
  return {
    create: asyncHandler<Request, Response>(async (req, res) => {
      const id = userId(req);
      const abort = new AbortController();
      res.on("close", () => {
        if (!res.writableEnded) abort.abort();
      });

      const open = () => {
        if (res.headersSent) return;
        res.status(200);
        res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("Connection", "keep-alive");
        res.setHeader("X-Accel-Buffering", "no");
        res.flushHeaders();
      };

      try {
        const lesson = await service.generate(id, req.body as CreateLessonInput, {
          signal: abort.signal,
          onText: (text) => {
            open();
            writeEvent(res, "delta", { text });
          },
        });
        open();
        writeEvent(res, "done", { data: lesson });
        res.end();
      } catch (error) {
        if (!res.headersSent) throw error;
        const appError = isAppError(error) ? error : new AppError("INTERNAL", { cause: error });
        req.log?.warn({ code: appError.code }, "lesson stream failed");
        writeEvent(res, "error", toErrorBody(appError, req.requestId));
        res.end();
      }
    }),

    get: asyncHandler<Request, Response>(async (req, res) => {
      sendData(res, await service.get(userId(req), String(req.params.id)));
    }),

    update: asyncHandler<Request, Response>(async (req, res) => {
      const input = req.body as UpdateLessonInput;
      sendData(res, await service.update(userId(req), String(req.params.id), input));
    }),

    remove: asyncHandler<Request, Response>(async (req, res) => {
      await service.remove(userId(req), String(req.params.id));
      res.status(204).end();
    }),

    images: asyncHandler<Request, Response>(async (req, res) => {
      sendData(res, await service.images(userId(req), String(req.params.id)));
    }),
  };
}
