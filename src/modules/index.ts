import { Router } from "express";
import { curriculumRouter } from "./curriculum/index.js";
import { createJobsModule } from "./jobs/index.js";
import { meRouter } from "./me/index.js";

/**
 * Builds the `/api/v1` router. The database handle is passed in so the same
 * modules can run against staging, local Docker or Testcontainers.
 */
export function createModulesRouter(database: Parameters<typeof createJobsModule>[0]): Router {
  const router = Router();

  router.use("/curricula", curriculumRouter);
  router.use("/jobs", createJobsModule(database));
  router.use("/me", meRouter);

  return router;
}
