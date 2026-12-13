import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../../core/errors.js";
import { asyncHandler, sendData } from "../../core/http.js";
import type { UsageService } from "./usage.service.js";

export interface UsageController {
  getUsage: RequestHandler;
}

/** Thin HTTP layer: read `req.user`, call the service, send the envelope. */
export function createUsageController(service: UsageService): UsageController {
  return {
    getUsage: asyncHandler<Request, Response>(async (req, res, next) => {
      if (req.user === undefined) {
        next(new AppError("UNAUTHENTICATED"));
        return;
      }

      sendData(res, await service.getUsage(req.user.id));
    }),
  };
}
