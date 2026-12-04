import type { RequestHandler } from "express";
import { AppError } from "../../core/errors.js";

// API-11 contract stub. The usage service replaces this once API-06 is approved
// as the module template; until then the response format is fixed by
// `usage.schemas.ts`.
export const getUsage: RequestHandler = (_req, _res, next) => {
  next(new AppError("NOT_IMPLEMENTED"));
};
