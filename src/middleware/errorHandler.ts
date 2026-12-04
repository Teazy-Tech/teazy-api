import type { ErrorRequestHandler } from "express";
import type { Logger } from "pino";
import { AppError, isAppError } from "../core/errors.js";
import { toErrorBody } from "../core/http.js";

export interface ErrorReportContext {
  requestId?: string;
  userId?: string;
}

/** Hook for Sentry or another reporter; called only for 5xx errors. */
export type ErrorReporter = (error: unknown, context: ErrorReportContext) => void;

export interface ErrorHandlerOptions {
  logger?: Logger;
  report?: ErrorReporter;
}

/**
 * Final middleware (README §4.3, §5). Maps `AppError` codes to HTTP status and
 * the error envelope; unknown errors become a generic 500 with no stack trace,
 * no original message and no cause leaked to the client.
 */
export function errorHandler(options: ErrorHandlerOptions = {}): ErrorRequestHandler {
  const { logger, report } = options;

  return (error, req, res, next) => {
    const appError = isAppError(error) ? error : new AppError("INTERNAL", { cause: error });
    const requestId = req.requestId;
    const userId = req.user?.id;
    const log = req.log ?? logger;

    if (appError.status >= 500) {
      log?.error({ err: error, code: appError.code, requestId, userId }, "request failed");
      report?.(error, { requestId, userId });
    } else {
      log?.warn({ err: error, code: appError.code, requestId, userId }, "request rejected");
    }

    if (res.headersSent) {
      next(error);
      return;
    }

    res.status(appError.status).json(toErrorBody(appError, requestId));
  };
}
