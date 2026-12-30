import { Router, type RequestHandler } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import type { DocumentsController } from "./documents.controller.js";
import { singleUpload } from "./documents.upload.js";

export interface DocumentsRouterOptions {
  controller: DocumentsController;
  /** Defaults to Supabase JWT verification; tests inject a verifier. */
  authenticate?: RequestHandler;
  maxUploadBytes?: number;
}

export function createDocumentsRouter(options: DocumentsRouterOptions): Router {
  const { controller, maxUploadBytes } = options;
  const auth = options.authenticate ?? authenticate();
  const router = Router();

  router.post("/ocr", auth, singleUpload(maxUploadBytes), controller.readDocument);

  return router;
}
