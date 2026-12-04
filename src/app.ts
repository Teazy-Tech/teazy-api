import express, { type Express, type RequestHandler } from "express";
import swaggerUi from "swagger-ui-express";
import { createLogger, type Logger } from "./core/logger.js";
import { errorHandler, type ErrorReporter } from "./middleware/errorHandler.js";
import { notFound } from "./middleware/notFound.js";
import { rawBody } from "./middleware/rawBody.js";
import { requestContext } from "./middleware/requestContext.js";
import { security } from "./middleware/security.js";
import { buildOpenApiDocument } from "./openapi/document.js";

export type ReadinessCheck = () => Promise<boolean>;

export interface WebhookRouter {
  path: string;
  router: RequestHandler;
}

export interface AppOptions {
  logger?: Logger;
  readiness?: ReadinessCheck;
  /** Router mounted at `/api/v1` (the modules router, once it exists). */
  apiRouter?: RequestHandler;
  /** Webhook routers mounted with `rawBody` before the JSON parser. */
  webhooks?: readonly WebhookRouter[];
  corsOrigins?: readonly string[];
  requestTimeoutMs?: number;
  jsonLimit?: string | number;
  reportError?: ErrorReporter;
  /** Serve Swagger UI at `/api/docs`. Enable only outside production. */
  exposeDocs?: boolean;
}

const readinessTimeoutMs = 2_000;
const DEFAULT_JSON_LIMIT = "1mb";

/**
 * Builds the Express app. Kept free of side effects (no listen, no DB connect)
 * so tests can import it with supertest.
 *
 * Global chain, in order (README §4): requestContext → security → webhook
 * rawBody routes → express.json → /api/v1 routers → notFound → errorHandler.
 */
export function createApp(options: AppOptions = {}): Express {
  const logger = options.logger ?? createLogger({ level: "silent" });
  const { readiness, apiRouter } = options;

  const app = express();
  app.disable("x-powered-by");

  app.use(requestContext({ logger }));
  app.use(
    security({
      corsOrigins: options.corsOrigins,
      requestTimeoutMs: options.requestTimeoutMs,
    }),
  );

  app.get("/healthz", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/readyz", async (req, res) => {
    const ready = readiness !== undefined && (await settleWithin(readiness(), readinessTimeoutMs));

    if (!ready) {
      req.log.warn("readiness check failed");
      res.status(503).json({ status: "unavailable" });
      return;
    }

    res.json({ status: "ready" });
  });

  for (const webhook of options.webhooks ?? []) {
    app.use(webhook.path, rawBody(), webhook.router);
  }

  app.use(express.json({ limit: options.jsonLimit ?? DEFAULT_JSON_LIMIT }));

  const openApiDocument = buildOpenApiDocument();
  app.get("/api/v1/openapi.json", (_req, res) => {
    res.json(openApiDocument);
  });

  if (options.exposeDocs === true) {
    app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(openApiDocument));
  }

  if (apiRouter !== undefined) {
    app.use("/api/v1", apiRouter);
  }

  app.use(notFound());
  app.use(errorHandler({ logger, report: options.reportError }));

  return app;
}

async function settleWithin(promise: Promise<boolean>, timeoutMs: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;

  try {
    return await Promise.race([
      promise,
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
  } catch {
    return false;
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
