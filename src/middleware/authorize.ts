import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../core/errors.js";
import { asyncHandler } from "../core/http.js";

/** Look up the roles held by a user (from `user_roles`). Injected so the
 * middleware stays testable and does not import a repository directly. */
export type RoleLookup = (userId: string) => Promise<readonly string[] | undefined>;

export interface AuthorizeOptions {
  getRoles: RoleLookup;
}

/**
 * Role check (README §4.3). Must run after `authenticate`.
 */
export function authorize(role: string, options: AuthorizeOptions): RequestHandler {
  return asyncHandler<Request, Response>(async (req, _res, next) => {
    const user = req.user;

    if (user === undefined) {
      next(new AppError("UNAUTHENTICATED"));
      return;
    }

    const roles = await options.getRoles(user.id);

    if (roles === undefined || !roles.includes(role)) {
      next(new AppError("FORBIDDEN"));
      return;
    }

    next();
  });
}
