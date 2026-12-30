import type { RequestHandler } from "express";
import multer from "multer";
import { AppError } from "../../core/errors.js";
import { MAX_UPLOAD_BYTES } from "./documents.schemas.js";

const MULTER_MESSAGES: Record<string, string> = {
  LIMIT_FILE_SIZE: "The file is larger than 10 MB.",
  LIMIT_FILE_COUNT: "Upload one file at a time.",
  LIMIT_UNEXPECTED_FILE: "Attach the image or PDF in the `file` field.",
};

/**
 * One file in the `file` field, kept in memory, at most 10 MB. Type and
 * content checks happen in the service, next to the encoding (AI-13).
 */
export function singleUpload(maxBytes: number = MAX_UPLOAD_BYTES): RequestHandler {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1, fields: 5 },
  }).single("file");

  return (req, res, next) => {
    upload(req, res, (error: unknown) => {
      if (error === undefined || error === null) {
        next();
        return;
      }
      if (error instanceof multer.MulterError) {
        const message = MULTER_MESSAGES[error.code] ?? "The upload could not be processed.";
        next(
          new AppError("VALIDATION_FAILED", {
            message,
            details: { fields: { file: [message] } },
            cause: error,
          }),
        );
        return;
      }
      next(error);
    });
  };
}
