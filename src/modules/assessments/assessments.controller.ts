import type { RequestHandler } from "express";
import { AppError } from "../../core/errors.js";

/** AI-14 contract: every endpoint answers 501 until the service lands. */
export interface AssessmentsController {
  create: RequestHandler;
  list: RequestHandler;
  get: RequestHandler;
  remove: RequestHandler;
  addPage: RequestHandler;
  replacePage: RequestHandler;
  pageImage: RequestHandler;
  removePage: RequestHandler;
  confirm: RequestHandler;
  mark: RequestHandler;
  updateMarks: RequestHandler;
  approve: RequestHandler;
  release: RequestHandler;
  setHumanMarks: RequestHandler;
}

const notImplemented: RequestHandler = (_req, _res, next) => {
  next(new AppError("NOT_IMPLEMENTED"));
};

export function createAssessmentsController(): AssessmentsController {
  return {
    create: notImplemented,
    list: notImplemented,
    get: notImplemented,
    remove: notImplemented,
    addPage: notImplemented,
    replacePage: notImplemented,
    pageImage: notImplemented,
    removePage: notImplemented,
    confirm: notImplemented,
    mark: notImplemented,
    updateMarks: notImplemented,
    approve: notImplemented,
    release: notImplemented,
    setHumanMarks: notImplemented,
  };
}
