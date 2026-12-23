import { Router, type RequestHandler } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.js";
import type { ResourcesController } from "./resources.controller.js";
import {
  CreateResourceBodySchema,
  ListResourcesQuerySchema,
  ResourceIdParamsSchema,
  ResourceImagesBodySchema,
  UpdateResourceBodySchema,
} from "./resources.schemas.js";

export interface ResourcesRouterOptions {
  controller: ResourcesController;
  /** Injected in tests; defaults to Supabase JWKS verification. */
  authenticate?: RequestHandler;
  /** Rate limit and idempotency (API-04), run after `authenticate` on routes that call a model. */
  guards?: RequestHandler[];
}

/** Per-route chain from README §4: authenticate → validate → controller. */
export function createResourcesRouter(options: ResourcesRouterOptions): Router {
  const auth = options.authenticate ?? authenticate();
  const { controller } = options;
  const router = Router();
  const guards = options.guards ?? [];
  const params = validate({ params: ResourceIdParamsSchema });
  const update = validate({ params: ResourceIdParamsSchema, body: UpdateResourceBodySchema });

  router.post(
    "/",
    auth,
    ...guards,
    validate({ body: CreateResourceBodySchema }),
    controller.create,
  );
  router.post(
    "/images",
    auth,
    ...guards,
    validate({ body: ResourceImagesBodySchema }),
    controller.images,
  );
  router.get("/", auth, validate({ query: ListResourcesQuerySchema }), controller.list);
  router.get("/:id", auth, params, controller.get);
  router.patch("/:id", auth, update, controller.update);
  router.delete("/:id", auth, params, controller.remove);

  return router;
}
