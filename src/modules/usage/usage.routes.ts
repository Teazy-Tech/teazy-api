import { Router, type RequestHandler } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import type { UsageController } from "./usage.controller.js";

export interface UsageRouterOptions {
  controller: UsageController;
  /** Injected in tests; defaults to Supabase JWKS verification. */
  authenticate?: RequestHandler;
}

/** Per-route chain from README §4: authenticate → controller (no body or params to validate). */
export function createUsageRouter(options: UsageRouterOptions): Router {
  const auth = options.authenticate ?? authenticate();
  const router = Router();

  router.get("/", auth, options.controller.getUsage);

  return router;
}
