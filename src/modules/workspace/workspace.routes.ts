import { Router, type RequestHandler } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.js";
import type { WorkspaceController } from "./workspace.controller.js";
import {
  WorkspaceItemParamsSchema,
  WorkspaceListQuerySchema,
  WorkspaceVideoParamsSchema,
} from "./workspace.schemas.js";

export interface WorkspaceRouterOptions {
  controller: WorkspaceController;
  /** Injected in tests; defaults to Supabase JWKS verification. */
  authenticate?: RequestHandler;
}

/** Per-route chain from README §4: authenticate → validate → controller. */
export function createWorkspaceRouter(options: WorkspaceRouterOptions): Router {
  const auth = options.authenticate ?? authenticate();
  const { controller } = options;
  const router = Router();

  router.get("/", auth, validate({ query: WorkspaceListQuerySchema }), controller.list);
  router.delete(
    "/video/:id",
    auth,
    validate({ params: WorkspaceVideoParamsSchema }),
    controller.removeVideo,
  );
  router.delete(
    "/:kind/:id",
    auth,
    validate({ params: WorkspaceItemParamsSchema }),
    controller.remove,
  );

  return router;
}
