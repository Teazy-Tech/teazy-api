import type { RequestHandler } from "express";
import { AppError } from "../../core/errors.js";

// API-05 contract stubs. API-06 replaces these with the real repository-backed
// service; until then the response format is fixed by `me.schemas.ts`.
export const getMe: RequestHandler = (_req, _res, next) => {
  next(new AppError("NOT_IMPLEMENTED"));
};

export const updateMe: RequestHandler = (_req, _res, next) => {
  next(new AppError("NOT_IMPLEMENTED"));
};
