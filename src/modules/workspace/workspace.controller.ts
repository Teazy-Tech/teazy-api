import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../../core/errors.js";
import { asyncHandler, sendData } from "../../core/http.js";
import type {
  WorkspaceItemParams,
  WorkspaceListQuery,
  WorkspaceVideoParams,
} from "./workspace.schemas.js";
import type { WorkspaceActor, WorkspaceService } from "./workspace.service.js";

export interface WorkspaceController {
  list: RequestHandler;
  remove: RequestHandler;
  removeVideo: RequestHandler;
}

/** Thin HTTP layer: read `req.user` and the validated query/params only. */
export function createWorkspaceController(service: WorkspaceService): WorkspaceController {
  function actorFrom(req: Request): WorkspaceActor | undefined {
    return req.user === undefined ? undefined : { userId: req.user.id };
  }

  return {
    list: asyncHandler<Request, Response>(async (req, res, next) => {
      const actor = actorFrom(req);

      if (actor === undefined) {
        next(new AppError("UNAUTHENTICATED"));
        return;
      }

      const query = req.query as unknown as WorkspaceListQuery;
      const page = await service.list(actor, {
        ...(query.kind === undefined ? {} : { kind: query.kind }),
        ...(query.q === undefined ? {} : { q: query.q }),
        ...(query.curriculum === undefined ? {} : { curriculum: query.curriculum }),
        ...(query.subject === undefined ? {} : { subject: query.subject }),
        ...(query.class === undefined ? {} : { classLevel: query.class }),
        ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
        limit: query.limit,
      });

      sendData(res, page.items, { meta: { nextCursor: page.nextCursor } });
    }),

    remove: asyncHandler<Request, Response>(async (req, res, next) => {
      const actor = actorFrom(req);

      if (actor === undefined) {
        next(new AppError("UNAUTHENTICATED"));
        return;
      }

      const params = req.params as unknown as WorkspaceItemParams;
      await service.remove(actor, params.kind, params.id);

      res.status(204).send();
    }),

    removeVideo: asyncHandler<Request, Response>(async (req, res, next) => {
      const actor = actorFrom(req);

      if (actor === undefined) {
        next(new AppError("UNAUTHENTICATED"));
        return;
      }

      const params = req.params as unknown as WorkspaceVideoParams;
      await service.remove(actor, "video", params.id);

      res.status(204).send();
    }),
  };
}
