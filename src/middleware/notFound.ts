import type { RequestHandler } from "express";
import { AppError } from "../core/errors.js";

/** Last route fallback: turns unmatched requests into a 404 envelope. */
export function notFound(): RequestHandler {
  return (_req, _res, next) => {
    next(new AppError("NOT_FOUND"));
  };
}
