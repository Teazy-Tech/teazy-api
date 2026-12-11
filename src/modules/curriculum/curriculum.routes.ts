import { Router } from "express";
import type { CurriculumController } from "./curriculum.controller.js";

export interface CurriculumRouterOptions {
  controller: CurriculumController;
}

export function createCurriculumRouter(options: CurriculumRouterOptions): Router {
  const { controller } = options;
  const router = Router();

  router.get("/", controller.list);

  return router;
}
