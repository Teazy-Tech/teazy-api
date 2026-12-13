import { Router } from "express";
import { createCurriculumModule } from "./curriculum/index.js";
import { createDocumentsModule } from "./documents/index.js";
import { createLessonsModule } from "./lessons/index.js";
import { createMeModule } from "./me/index.js";
import { createQuizzesModule } from "./quizzes/index.js";
import { createResourcesModule } from "./resources/index.js";
import { createUsageModule } from "./usage/index.js";
import { createWorkspaceModule } from "./workspace/index.js";

/**
 * Builds the `/api/v1` router. The database handle is passed in so the same
 * modules can run against staging, local Docker or Testcontainers.
 */
export function createModulesRouter(database: Parameters<typeof createMeModule>[0]): Router {
  const router = Router();

  router.use("/curricula", createCurriculumModule(database));
  router.use("/documents", createDocumentsModule());
  router.use("/lessons", createLessonsModule(database));
  router.use("/me", createMeModule(database));
  router.use("/quizzes", createQuizzesModule(database));
  router.use("/resources", createResourcesModule(database));
  router.use("/usage", createUsageModule(database));
  router.use("/workspace", createWorkspaceModule(database));

  return router;
}
