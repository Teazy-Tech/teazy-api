import { AppError } from "../../core/errors.js";
import type { WorkspaceItem, WorkspaceRepository } from "./workspace.repository.js";
import type { WorkspaceCursor, WorkspaceKind, WorkspaceType } from "./workspace.types.js";

/** Verified identity handed from the controller; never taken from the body. */
export interface WorkspaceActor {
  userId: string;
}

export interface WorkspaceItemDto {
  kind: WorkspaceKind;
  type: WorkspaceType;
  id: string;
  title: string;
  curriculum: string | null;
  subject: string | null;
  classLevel: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListWorkspaceInput {
  kind?: WorkspaceKind;
  q?: string;
  curriculum?: string;
  subject?: string;
  classLevel?: string;
  cursor?: string;
  limit: number;
}

export interface WorkspacePage {
  items: WorkspaceItemDto[];
  nextCursor: string | null;
}

export interface WorkspaceService {
  list(actor: WorkspaceActor, input: ListWorkspaceInput): Promise<WorkspacePage>;
  remove(actor: WorkspaceActor, kind: WorkspaceKind, id: string): Promise<void>;
}

export function createWorkspaceService({
  repository,
}: {
  repository: WorkspaceRepository;
}): WorkspaceService {
  return {
    async list(actor, input) {
      const cursor = input.cursor === undefined ? undefined : decodeCursor(input.cursor);

      const { items, hasMore } = await repository.list({
        userId: actor.userId,
        ...(input.kind === undefined ? {} : { kinds: [input.kind] }),
        ...(input.q === undefined ? {} : { q: input.q }),
        ...(input.curriculum === undefined ? {} : { curriculum: input.curriculum }),
        ...(input.subject === undefined ? {} : { subject: input.subject }),
        ...(input.classLevel === undefined ? {} : { classLevel: input.classLevel }),
        ...(cursor === undefined ? {} : { cursor }),
        limit: input.limit,
      });

      const last = items.at(-1);
      const nextCursor =
        hasMore && last !== undefined
          ? encodeCursor({ createdAt: last.createdAt, id: last.id })
          : null;

      return { items: items.map(toDto), nextCursor };
    },

    async remove(actor, kind, id) {
      const removed = await repository.remove(actor.userId, kind, id);

      if (!removed) {
        throw new AppError("NOT_FOUND", { message: "Workspace item not found." });
      }
    },
  };
}

function toDto(item: WorkspaceItem): WorkspaceItemDto {
  return {
    kind: item.kind,
    type: item.type,
    id: item.id,
    title: item.title,
    curriculum: item.curriculum,
    subject: item.subject,
    classLevel: item.classLevel,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

/** Opaque, URL-safe keyset cursor: `(created_at, id)` of the last row. */
function encodeCursor(cursor: WorkspaceCursor): string {
  return Buffer.from(
    JSON.stringify({ createdAt: cursor.createdAt.toISOString(), id: cursor.id }),
    "utf8",
  ).toString("base64url");
}

function decodeCursor(raw: string): WorkspaceCursor {
  let parsed: unknown;

  try {
    parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    throw new AppError("VALIDATION_FAILED", { message: "Invalid cursor." });
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    typeof (parsed as { createdAt?: unknown }).createdAt !== "string" ||
    typeof (parsed as { id?: unknown }).id !== "string"
  ) {
    throw new AppError("VALIDATION_FAILED", { message: "Invalid cursor." });
  }

  const createdAt = new Date((parsed as { createdAt: string }).createdAt);

  if (Number.isNaN(createdAt.getTime())) {
    throw new AppError("VALIDATION_FAILED", { message: "Invalid cursor." });
  }

  return { createdAt, id: (parsed as { id: string }).id };
}
