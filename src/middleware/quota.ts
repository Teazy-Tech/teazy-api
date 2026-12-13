import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../core/errors.js";
import { asyncHandler } from "../core/http.js";
import type { QuotaKind, QuotaStore } from "../db/repositories/quota.repository.js";

export interface QuotaOptions {
  store: QuotaStore;
  /** Maximum committed + reserved uses allowed in the period. */
  limit: number;
  /** Seconds before an uncommitted reservation is treated as abandoned. */
  ttlSeconds?: number;
  /** Injected in tests; defaults to the wall clock. */
  now?: () => Date;
}

const DEFAULT_TTL_SECONDS = 300;

/**
 * Reserve-then-commit quota (README §3, §4). The reservation is made before the
 * handler runs; a 2xx/3xx commits it, anything else (including an aborted
 * client disconnect that never finishes) never counts; see `ttlSeconds`.
 */
export function quota(kind: QuotaKind, options: QuotaOptions): RequestHandler {
  const { store, limit } = options;
  const ttlSeconds = options.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  const now = options.now ?? (() => new Date());

  return asyncHandler<Request, Response>(async (req, res, next) => {
    const user = req.user;

    if (user === undefined) {
      next(new AppError("UNAUTHENTICATED"));
      return;
    }

    const periodStart = monthStart(now());
    const result = await store.reserve({
      userId: user.id,
      kind,
      periodStart,
      limit,
      ttlSeconds,
    });

    if (!result.reserved) {
      next(
        new AppError("QUOTA_EXCEEDED", {
          details: {
            kind,
            limit: result.limit,
            used: result.used,
            reserved: result.reservedCount,
          },
        }),
      );
      return;
    }

    const { reservation } = result;
    let settled = false;
    const settle = (commit: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;

      const settlement = commit ? store.commit(reservation) : store.release(reservation);
      settlement.catch((error: unknown) => {
        req.log?.error({ err: error, kind }, "quota settlement failed");
      });
    };

    // Settled when the response finishes. If the client disconnects first, the
    // handler may still be running and may still save its work, so the
    // reservation is left to expire after `ttlSeconds` rather than released
    // (releasing would let a generation that completes go uncounted).
    res.once("finish", () => settle(res.statusCode >= 200 && res.statusCode < 400));

    next();
  });
}

function monthStart(date: Date): string {
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${date.getUTCFullYear()}-${month}-01`;
}
