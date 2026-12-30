import { Router, type RequestHandler } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.js";
import type { QuizzesController } from "./quizzes.controller.js";
import {
  CreateQuizBodySchema,
  QuizIdParamsSchema,
  UpdateQuizBodySchema,
} from "./quizzes.schemas.js";

export interface QuizzesRouterOptions {
  controller: QuizzesController;
  /** Injected in tests; defaults to Supabase JWKS verification. */
  authenticate?: RequestHandler;
  /** Rate limit and idempotency (API-04), run after `authenticate` on routes that call a model. */
  guards?: RequestHandler[];
}

/** Per-route chain from README §4: authenticate → validate → controller. */
export function createQuizzesRouter(options: QuizzesRouterOptions): Router {
  const auth = options.authenticate ?? authenticate();
  const { controller } = options;
  const router = Router();
  const guards = options.guards ?? [];
  const params = validate({ params: QuizIdParamsSchema });

  router.post("/", auth, ...guards, validate({ body: CreateQuizBodySchema }), controller.create);
  router.get("/", auth, controller.list);
  router.get("/:id", auth, params, controller.get);
  router.patch(
    "/:id",
    auth,
    validate({ params: QuizIdParamsSchema, body: UpdateQuizBodySchema }),
    controller.update,
  );
  router.delete("/:id", auth, params, controller.remove);

  return router;
}
