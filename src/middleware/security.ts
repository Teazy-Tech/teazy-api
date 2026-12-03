import cors from "cors";
import { Router, type RequestHandler } from "express";
import helmet from "helmet";
import { AppError } from "../core/errors.js";

export interface SecurityOptions {
  /** Web origins allowed to call the API. Empty means same-origin only. */
  corsOrigins?: readonly string[];
  requestTimeoutMs?: number;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

/**
 * `helmet`, the CORS allowlist and a request timeout (README §4.3).
 * Returns a router so the whole security group mounts as one unit.
 */
export function security(options: SecurityOptions = {}): Router {
  const { corsOrigins = [], requestTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS } = options;
  const router = Router();

  router.use(helmet());
  router.use(
    cors({
      credentials: true,
      origin(origin, callback) {
        // No Origin header: server-to-server or tests. Allowed.
        if (origin === undefined || corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }

        // Reject by omitting the CORS headers; the browser blocks the response.
        callback(null, false);
      },
    }),
  );
  router.use(requestTimeout(requestTimeoutMs));

  return router;
}

function requestTimeout(timeoutMs: number): RequestHandler {
  return (_req, res, next) => {
    const timer = setTimeout(() => {
      if (!res.headersSent) {
        next(new AppError("REQUEST_TIMEOUT"));
      }
    }, timeoutMs);

    const clear = (): void => clearTimeout(timer);
    res.on("finish", clear);
    res.on("close", clear);

    next();
  };
}
