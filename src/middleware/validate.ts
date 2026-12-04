import type { RequestHandler } from "express";
import type { ZodType } from "zod";
import { AppError } from "../core/errors.js";

export interface ValidationSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

type Location = keyof ValidationSchemas;

const LOCATIONS: readonly Location[] = ["body", "params", "query"];

/**
 * Zod parsing (README §4.3). Replaces each parsed location with its typed
 * value and returns `400 VALIDATION_FAILED` with per-field errors.
 */
export function validate(schemas: ValidationSchemas): RequestHandler {
  return (req, _res, next) => {
    const fields: Record<string, string[]> = {};

    for (const location of LOCATIONS) {
      const schema = schemas[location];

      if (schema === undefined) {
        continue;
      }

      const result = schema.safeParse(req[location]);

      if (!result.success) {
        for (const issue of result.error.issues) {
          const path = [location, ...issue.path.map(String)].join(".");
          (fields[path] ??= []).push(issue.message);
        }
        continue;
      }

      // Express 5 makes `req.query` a getter, so assignment would throw; an own
      // data property shadows it and keeps the parsed value for handlers.
      Object.defineProperty(req, location, {
        value: result.data,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }

    if (Object.keys(fields).length > 0) {
      next(new AppError("VALIDATION_FAILED", { details: { fields } }));
      return;
    }

    next();
  };
}
