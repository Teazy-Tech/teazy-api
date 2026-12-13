import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../../core/errors.js";
import { asyncHandler, sendData } from "../../core/http.js";
import type { MeActor, MeService, UpdateMeInput } from "./me.service.js";

export interface MeController {
  getMe: RequestHandler;
  updateMe: RequestHandler;
}

/** Thin HTTP layer: read `req.user`, call one service method, send the envelope. */
export function createMeController(service: MeService): MeController {
  function actorFrom(req: Request): MeActor | undefined {
    const user = req.user;

    if (user === undefined) {
      return undefined;
    }

    return user.email === undefined ? { userId: user.id } : { userId: user.id, email: user.email };
  }

  return {
    getMe: asyncHandler<Request, Response>(async (req, res, next) => {
      const actor = actorFrom(req);

      if (actor === undefined) {
        next(new AppError("UNAUTHENTICATED"));
        return;
      }

      sendData(res, await service.getProfile(actor));
    }),

    updateMe: asyncHandler<Request, Response>(async (req, res, next) => {
      const actor = actorFrom(req);

      if (actor === undefined) {
        next(new AppError("UNAUTHENTICATED"));
        return;
      }

      sendData(res, await service.updateProfile(actor, req.body as UpdateMeInput));
    }),
  };
}
