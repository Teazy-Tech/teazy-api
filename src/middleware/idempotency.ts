import { createHash } from "node:crypto";
import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../core/errors.js";
import { asyncHandler } from "../core/http.js";
import type { IdempotencyStore } from "../db/repositories/idempotency.repository.js";

export interface IdempotencyOptions {
  store: IdempotencyStore;
  /** When false, requests without an `Idempotency-Key` pass through. */
  required?: boolean;
}

const MAX_KEY_LENGTH = 255;

/**
 * `Idempotency-Key` replay (README §4, §5). The first request runs the handler
 * and stores its 2xx response; a retry with the same key and the same request
 * replays that response without running the handler again. Reusing a key for a
 * different request is a `CONFLICT`; failures release the key so a retry is
 * allowed.
 */
export function idempotency(options: IdempotencyOptions): RequestHandler {
  const { store, required = true } = options;

  return asyncHandler<Request, Response>(async (req, res, next) => {
    const user = req.user;

    if (user === undefined) {
      next(new AppError("UNAUTHENTICATED"));
      return;
    }

    const header = req.get("Idempotency-Key")?.trim();

    if (header === undefined || header.length === 0) {
      if (!required) {
        next();
        return;
      }

      next(invalidKey("An Idempotency-Key header is required."));
      return;
    }

    if (header.length > MAX_KEY_LENGTH) {
      next(invalidKey(`Idempotency-Key must be at most ${MAX_KEY_LENGTH} characters.`));
      return;
    }

    const result = await store.begin({
      userId: user.id,
      key: header,
      requestHash: hashRequest(req),
    });

    if (result.outcome === "replay") {
      res.setHeader("Idempotent-Replayed", "true");
      res.status(result.statusCode).json(result.body);
      return;
    }

    if (result.outcome === "conflict") {
      next(
        new AppError("CONFLICT", {
          message: "This Idempotency-Key was already used with a different request.",
        }),
      );
      return;
    }

    if (result.outcome === "in_progress") {
      next(
        new AppError("CONFLICT", {
          message: "A request with this Idempotency-Key is still in progress.",
        }),
      );
      return;
    }

    const originalJson = res.json.bind(res);
    let captured: unknown;
    let hasCapturedBody = false;

    res.json = ((body: unknown) => {
      captured = body;
      hasCapturedBody = true;
      return originalJson(body);
    }) as typeof res.json;

    let settled = false;
    const settle = (): void => {
      if (settled) {
        return;
      }
      settled = true;

      if (res.statusCode >= 200 && res.statusCode < 300 && hasCapturedBody) {
        const completion = store.complete({
          id: result.id,
          statusCode: res.statusCode,
          body: captured,
        });
        completion.catch((error: unknown) => {
          req.log?.error({ err: error }, "idempotency response was not stored");
        });
      } else {
        const abandonment = store.abandon(result.id);
        abandonment.catch((error: unknown) => {
          req.log?.error({ err: error }, "idempotency key was not released");
        });
      }
    };

    // Settled when the response finishes. If the client disconnects first, the
    // handler may still be running and may still save its work, so the key stays
    // "in progress" (a retry gets a 409) until it is taken over as stale.
    res.once("finish", settle);

    next();
  });
}

function invalidKey(message: string): AppError {
  return new AppError("VALIDATION_FAILED", {
    details: { fields: { "header.Idempotency-Key": [message] } },
  });
}

function hashRequest(req: Request): string {
  const payload = stableStringify({
    method: req.method,
    path: req.originalUrl,
    body: req.body,
  });

  return createHash("sha256").update(payload).digest("hex");
}

/** Deterministic JSON so key order in the body cannot change the hash. */
function stableStringify(value: unknown): string {
  if (value === undefined) {
    return "undefined";
  }

  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`);

  return `{${entries.join(",")}}`;
}
