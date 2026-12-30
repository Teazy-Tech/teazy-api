import { Router, type RequestHandler } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.js";
import type { LessonsController } from "./lessons.controller.js";
import {
  CreateLessonBodySchema,
  LessonIdParamsSchema,
  UpdateLessonBodySchema,
} from "./lessons.schemas.js";

export interface LessonsRouterOptions {
  controller: LessonsController;
  /** Injected in tests; defaults to Supabase JWKS verification. */
  authenticate?: RequestHandler;
  /** Rate limit and idempotency (API-04), run after `authenticate` on routes that call a model. */
  guards?: RequestHandler[];
}

/** Per-route chain from README §4: authenticate → validate → controller. */
export function createLessonsRouter(options: LessonsRouterOptions): Router {
  const auth = options.authenticate ?? authenticate();
  const { controller } = options;
  const router = Router();
  const guards = options.guards ?? [];
  const params = validate({ params: LessonIdParamsSchema });
  const update = validate({ params: LessonIdParamsSchema, body: UpdateLessonBodySchema });

  router.post("/", auth, ...guards, validate({ body: CreateLessonBodySchema }), controller.create);
  router.get("/:id", auth, params, controller.get);
  router.patch("/:id", auth, update, controller.update);
  router.delete("/:id", auth, params, controller.remove);
  router.post("/:id/images", auth, ...guards, params, controller.images);

  return router;
}
