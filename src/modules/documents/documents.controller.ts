import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../../core/errors.js";
import { asyncHandler, sendData } from "../../core/http.js";
import type { DocumentsService } from "./documents.service.js";

export interface DocumentsController {
  readDocument: RequestHandler;
}

const MISSING_FILE_MESSAGE = "Attach the image or PDF in the `file` field.";

/** Thin HTTP layer: one service call, then the `{ data }` envelope. */
export function createDocumentsController(service: DocumentsService): DocumentsController {
  return {
    readDocument: asyncHandler<Request, Response>(async (req, res) => {
      if (req.user === undefined) throw new AppError("UNAUTHENTICATED");
      if (req.file === undefined) {
        throw new AppError("VALIDATION_FAILED", {
          message: MISSING_FILE_MESSAGE,
          details: { fields: { file: [MISSING_FILE_MESSAGE] } },
        });
      }

      const result = await service.readDocument(req.user.id, {
        bytes: req.file.buffer,
        mimeType: req.file.mimetype,
      });
      if (!result.ok) throw result.error;

      sendData(res, result.value);
    }),
  };
}
