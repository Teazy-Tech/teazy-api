import express, { type Request, type RequestHandler } from "express";

export interface RawBodyOptions {
  limit?: string | number;
}

/**
 * Captures the exact request bytes for webhook signature checks (README §4.3).
 * Mount webhook routers with this *before* `express.json()`.
 */
export function rawBody(options: RawBodyOptions = {}): RequestHandler {
  return express.raw({
    type: "*/*",
    limit: options.limit ?? "1mb",
    verify: (req, _res, buffer) => {
      (req as Request).rawBody = Buffer.from(buffer);
    },
  });
}
