import { Router } from "express";
import { createAssessmentsModule } from "./assessments/index.js";
import { createCurriculumModule } from "./curriculum/index.js";
import { createDocumentsModule } from "./documents/index.js";
import { createLessonsModule } from "./lessons/index.js";
import { createMeModule } from "./me/index.js";
import { createQuizzesModule } from "./quizzes/index.js";
import { createResourcesModule } from "./resources/index.js";
import { createPlanQuota, createUsageModule } from "./usage/index.js";
import { createWorkspaceModule } from "./workspace/index.js";

/**
 * Builds the `/api/v1` router. The database handle is passed in so the same
 * modules can run against staging, local Docker or Testcontainers.
 */
export function createModulesRouter(database: Parameters<typeof createMeModule>[0]): Router {
  const router = Router();
  // One allowance, enforced where lessons, quizzes and resources are made and
  // shown by GET /usage, so the two can't disagree.
  const quota = createPlanQuota(database);

  router.use("/assessments", createAssessmentsModule(database));
  router.use("/curricula", createCurriculumModule(database));
  router.use("/documents", createDocumentsModule());
  router.use("/lessons", createLessonsModule(database, { quota }));
  router.use("/me", createMeModule(database));
  router.use("/quizzes", createQuizzesModule(database, { quota }));
  router.use("/resources", createResourcesModule(database, { quota }));
  router.use("/usage", createUsageModule(database));
  router.use("/workspace", createWorkspaceModule(database));

  return router;
}
