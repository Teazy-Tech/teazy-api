import type { RequestHandler } from "express";
import { AppError } from "../../core/errors.js";

// API-05 contract stub. API-06 replaces this with the seeded curricula list.
export const listCurricula: RequestHandler = (_req, _res, next) => {
  next(new AppError("NOT_IMPLEMENTED"));
};
