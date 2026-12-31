import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../../core/errors.js";
import { asyncHandler, sendData } from "../../core/http.js";
import type { JobsService } from "./jobs.service.js";

export interface JobsController {
  getJob: RequestHandler;
}

/** Thin HTTP layer: read the verified user id and path param, call the service. */
export function createJobsController(service: JobsService): JobsController {
  return {
    getJob: asyncHandler<Request, Response>(async (req, res, next) => {
      const userId = req.user?.id;

      if (userId === undefined) {
        next(new AppError("UNAUTHENTICATED"));
        return;
      }

      const jobId = req.params.id as string;
      sendData(res, await service.getJob(userId, jobId));
    }),
  };
}
