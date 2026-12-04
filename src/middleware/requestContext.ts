import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import type { Logger } from "pino";

const REQUEST_ID_HEADER = "X-Request-Id";
// Only accept request ids we can safely put in logs and headers.
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

export interface RequestContextOptions {
  logger: Logger;
}

/**
 * First middleware in the chain (README §4.3): accept or generate a request id,
 * attach a child logger, echo the id, and log the final status + duration.
 */
export function requestContext(options: RequestContextOptions): RequestHandler {
  const { logger } = options;

  return (req, res, next) => {
    const incoming = req.get(REQUEST_ID_HEADER)?.trim();
    const requestId =
      incoming !== undefined && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();
    const startedAt = process.hrtime.bigint();

    req.requestId = requestId;
    req.log = logger.child({ requestId });
    res.setHeader(REQUEST_ID_HEADER, requestId);

    res.on("finish", () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      req.log.info(
        { method: req.method, path: req.originalUrl, status: res.statusCode, durationMs },
        "request completed",
      );
    });

    next();
  };
}
