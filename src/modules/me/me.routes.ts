import { Router, type RequestHandler } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.js";
import type { MeController } from "./me.controller.js";
import { UpdateProfileBodySchema } from "./me.schemas.js";

export interface MeRouterOptions {
  controller: MeController;
  /** Injected in tests; defaults to Supabase JWKS verification. */
  authenticate?: RequestHandler;
}

/** Per-route chain from README §4: authenticate → validate → controller. */
export function createMeRouter(options: MeRouterOptions): Router {
  const auth = options.authenticate ?? authenticate();
  const { controller } = options;
  const router = Router();

  router.get("/", auth, controller.getMe);
  router.patch("/", auth, validate({ body: UpdateProfileBodySchema }), controller.updateMe);

  return router;
}
