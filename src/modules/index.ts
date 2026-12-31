import { Router, type RequestHandler } from "express";
import { createAssessmentsModule } from "./assessments/index.js";
import { createBillingModule } from "./billing/index.js";
import { createCurriculumModule } from "./curriculum/index.js";
import { createDocumentsModule } from "./documents/index.js";
import { createJobsModule } from "./jobs/index.js";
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
export interface ModulesRouterOptions {
  /** Rate limit and idempotency (API-04) per route bucket; `server.ts` passes the database-backed ones. */
  generationGuards?: (bucket: string) => RequestHandler[];
}

export function createModulesRouter(
  database: Parameters<typeof createMeModule>[0],
  options: ModulesRouterOptions = {},
): Router {
  const router = Router();
  const guards = (bucket: string) => options.generationGuards?.(bucket) ?? [];
  // One allowance, enforced where lessons, quizzes and resources are made and
  // shown by GET /usage, so the two can't disagree.
  const quota = createPlanQuota(database);

  router.use("/assessments", createAssessmentsModule(database));
  router.use("/", createBillingModule(database));
  router.use("/curricula", createCurriculumModule(database));
  router.use("/documents", createDocumentsModule());
  router.use("/jobs", createJobsModule(database));
  router.use("/lessons", createLessonsModule(database, { quota, guards: guards("lessons") }));
  router.use("/me", createMeModule(database));
  router.use("/quizzes", createQuizzesModule(database, { quota, guards: guards("quizzes") }));
  router.use("/resources", createResourcesModule(database, { quota, guards: guards("resources") }));
  router.use("/usage", createUsageModule(database));
  router.use("/workspace", createWorkspaceModule(database));

  return router;
}
