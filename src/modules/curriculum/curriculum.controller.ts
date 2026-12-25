import type { Request, RequestHandler, Response } from "express";
import { asyncHandler, sendData } from "../../core/http.js";
import type { CurriculumService } from "./curriculum.service.js";

export interface CurriculumController {
  list: RequestHandler;
}

/** Thin HTTP layer: one service call, then the `{ data }` envelope. */
export function createCurriculumController(service: CurriculumService): CurriculumController {
  return {
    list: asyncHandler<Request, Response>(async (_req, res) => {
      // The catalogue is public and changes only with a deploy/migration.
      res.setHeader("Cache-Control", "public, max-age=3600");
      sendData(res, await service.list());
    }),
  };
}
