import { Router, type RequestHandler } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.js";
import type { JobsController } from "./jobs.controller.js";
import { JobIdParamsSchema } from "./jobs.schemas.js";

export interface JobsRouterOptions {
  controller: JobsController;
  /** Injected in tests; defaults to Supabase JWKS verification. */
  authenticate?: RequestHandler;
}

/** Per-route chain from README §4: authenticate → validate → controller. */
export function createJobsRouter(options: JobsRouterOptions): Router {
  const auth = options.authenticate ?? authenticate();
  const { controller } = options;
  const router = Router();

  router.get("/:id", auth, validate({ params: JobIdParamsSchema }), controller.getJob);

  return router;
}
