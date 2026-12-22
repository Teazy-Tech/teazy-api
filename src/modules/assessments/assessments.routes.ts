import { Router, type RequestHandler } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.js";
import { singleUpload } from "../documents/index.js";
import type { AssessmentsController } from "./assessments.controller.js";
import {
  AssessmentIdParamsSchema,
  AssessmentListQuerySchema,
  AssessmentPageParamsSchema,
  ConfirmBodySchema,
  CreateAssessmentBodySchema,
  HumanMarksBodySchema,
  UpdateMarksBodySchema,
} from "./assessments.schemas.js";

export interface AssessmentsRouterOptions {
  controller: AssessmentsController;
  /** Injected in tests; defaults to Supabase JWKS verification. */
  authenticate?: RequestHandler;
}

/** Per-route chain from README §4: authenticate → validate (or upload) → controller. */
export function createAssessmentsRouter(options: AssessmentsRouterOptions): Router {
  const auth = options.authenticate ?? authenticate();
  const { controller: c } = options;
  const router = Router();
  const id = validate({ params: AssessmentIdParamsSchema });
  const page = validate({ params: AssessmentPageParamsSchema });
  const upload = singleUpload();

  router.post("/", auth, validate({ body: CreateAssessmentBodySchema }), c.create);
  router.get("/", auth, validate({ query: AssessmentListQuerySchema }), c.list);
  router.get("/:id", auth, id, c.get);
  router.delete("/:id", auth, id, c.remove);
  router.post("/:id/pages", auth, id, upload, c.addPage);
  router.put("/:id/pages/:pageId", auth, page, upload, c.replacePage);
  router.get("/:id/pages/:pageId/image", auth, page, c.pageImage);
  router.delete("/:id/pages/:pageId", auth, page, c.removePage);
  router.post(
    "/:id/confirm",
    auth,
    validate({ params: AssessmentIdParamsSchema, body: ConfirmBodySchema }),
    c.confirm,
  );
  router.post("/:id/mark", auth, id, c.mark);
  router.patch(
    "/:id/marks",
    auth,
    validate({ params: AssessmentIdParamsSchema, body: UpdateMarksBodySchema }),
    c.updateMarks,
  );
  router.post("/:id/approve", auth, id, c.approve);
  router.post("/:id/release", auth, id, c.release);
  router.put(
    "/:id/human-marks",
    auth,
    validate({ params: AssessmentIdParamsSchema, body: HumanMarksBodySchema }),
    c.setHumanMarks,
  );

  return router;
}
