import type { RequestHandler, Router } from "express";
import { createDocumentsController } from "./documents.controller.js";
import { createDocumentsRouter } from "./documents.routes.js";
import { createDefaultDocumentsService, type DocumentsService } from "./documents.service.js";

export * from "./documents.schemas.js";
export { createDocumentsService } from "./documents.service.js";
export type {
  DocumentsService,
  DocumentsServiceDeps,
  ReadyDocument,
  UploadedDocument,
} from "./documents.service.js";

export interface DocumentsModuleOptions {
  service?: DocumentsService;
  authenticate?: RequestHandler;
  maxUploadBytes?: number;
}

/** Handwriting OCR (AI-13). Tests pass a service built on fake providers. */
export function createDocumentsModule(options: DocumentsModuleOptions = {}): Router {
  const service = options.service ?? createDefaultDocumentsService();
  return createDocumentsRouter({
    controller: createDocumentsController(service),
    authenticate: options.authenticate,
    maxUploadBytes: options.maxUploadBytes,
  });
}

export const documentsRouter = createDocumentsModule();
