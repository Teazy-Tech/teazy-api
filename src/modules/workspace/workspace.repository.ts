import { and, desc, eq, ilike, lt, or, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import type { Database } from "../../db/client.js";
import {
  savedAssessments,
  savedLessons,
  savedMarkingSchemes,
  savedQuizzes,
  savedResources,
  videoJobs,
} from "../../db/schema/index.js";
import type { WorkspaceCursor, WorkspaceKind, WorkspaceType } from "./workspace.types.js";

export interface WorkspaceItem {
  kind: WorkspaceKind;
  type: WorkspaceType;
  id: string;
  title: string;
  curriculum: string | null;
  subject: string | null;
  classLevel: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WorkspaceQuery {
  userId: string;
  /** When omitted every kind is included (the mixed list). */
  kinds?: readonly WorkspaceKind[];
  q?: string;
  curriculum?: string;
  subject?: string;
  classLevel?: string;
  cursor?: WorkspaceCursor;
  limit: number;
}

export interface WorkspaceListing {
  items: WorkspaceItem[];
  hasMore: boolean;
}

const MAX_LIMIT = 100;

/**
 * Workspace reads and deletes (README §6, API-10). The API reads the legacy
 * `saved_*` tables first; the unified `generations` table will later be hidden
 * behind this repository. Every query filters by the `userId` from the token.
 */
export function createWorkspaceRepository(db: Database) {
  async function listLessons(query: WorkspaceQuery, take: number): Promise<WorkspaceItem[]> {
    const rows = await db
      .select({
        id: savedLessons.id,
        title: savedLessons.title,
        curriculum: savedLessons.curriculum,
        subject: savedLessons.subject,
        classLevel: savedLessons.classLevel,
        createdAt: savedLessons.createdAt,
        updatedAt: savedLessons.updatedAt,
      })
      .from(savedLessons)
      .where(
        and(
          eq(savedLessons.userId, query.userId),
          eqOrUndefined(savedLessons.curriculum, query.curriculum),
          eqOrUndefined(savedLessons.subject, query.subject),
          eqOrUndefined(savedLessons.classLevel, query.classLevel),
          search(
            [
              savedLessons.title,
              savedLessons.subject,
              savedLessons.topic,
              savedLessons.classLevel,
              savedLessons.curriculum,
            ],
            query.q,
          ),
          cursorAfter(savedLessons.createdAt, savedLessons.id, query.cursor),
        ),
      )
      .orderBy(desc(savedLessons.createdAt), desc(savedLessons.id))
      .limit(take);

    return rows.map((row) => ({ kind: "lesson", type: "lesson", ...row }));
  }

  async function listQuizzes(query: WorkspaceQuery, take: number): Promise<WorkspaceItem[]> {
    const rows = await db
      .select({
        id: savedQuizzes.id,
        title: savedQuizzes.title,
        curriculum: savedQuizzes.curriculum,
        subject: savedQuizzes.subject,
        classLevel: savedQuizzes.classLevel,
        createdAt: savedQuizzes.createdAt,
        updatedAt: savedQuizzes.updatedAt,
      })
      .from(savedQuizzes)
      .where(
        and(
          eq(savedQuizzes.userId, query.userId),
          eqOrUndefined(savedQuizzes.curriculum, query.curriculum),
          eqOrUndefined(savedQuizzes.subject, query.subject),
          eqOrUndefined(savedQuizzes.classLevel, query.classLevel),
          search(
            [
              savedQuizzes.title,
              savedQuizzes.subject,
              savedQuizzes.topic,
              savedQuizzes.classLevel,
              savedQuizzes.curriculum,
            ],
            query.q,
          ),
          cursorAfter(savedQuizzes.createdAt, savedQuizzes.id, query.cursor),
        ),
      )
      .orderBy(desc(savedQuizzes.createdAt), desc(savedQuizzes.id))
      .limit(take);

    return rows.map((row) => ({ kind: "quiz", type: "quiz", ...row }));
  }

  async function listAssessments(query: WorkspaceQuery, take: number): Promise<WorkspaceItem[]> {
    const rows = await db
      .select({
        id: savedAssessments.id,
        title: savedAssessments.title,
        curriculum: savedAssessments.curriculum,
        subject: savedAssessments.subject,
        classLevel: savedAssessments.classLevel,
        createdAt: savedAssessments.createdAt,
        updatedAt: savedAssessments.updatedAt,
      })
      .from(savedAssessments)
      .where(
        and(
          eq(savedAssessments.userId, query.userId),
          eqOrUndefined(savedAssessments.curriculum, query.curriculum),
          eqOrUndefined(savedAssessments.subject, query.subject),
          eqOrUndefined(savedAssessments.classLevel, query.classLevel),
          search(
            [
              savedAssessments.title,
              savedAssessments.subject,
              savedAssessments.studentName,
              savedAssessments.assessmentType,
            ],
            query.q,
          ),
          cursorAfter(savedAssessments.createdAt, savedAssessments.id, query.cursor),
        ),
      )
      .orderBy(desc(savedAssessments.createdAt), desc(savedAssessments.id))
      .limit(take);

    return rows.map((row) => ({ kind: "assessment", type: "assessment", ...row }));
  }

  async function listResources(query: WorkspaceQuery, take: number): Promise<WorkspaceItem[]> {
    // `saved_resources` has no curriculum, subject or class columns yet, so it
    // cannot satisfy those filters; omit it rather than return wrong rows.
    if (
      query.curriculum !== undefined ||
      query.subject !== undefined ||
      query.classLevel !== undefined
    ) {
      return [];
    }

    const rows = await db
      .select({
        id: savedResources.id,
        resourceKind: savedResources.kind,
        title: savedResources.title,
        createdAt: savedResources.createdAt,
        updatedAt: savedResources.updatedAt,
      })
      .from(savedResources)
      .where(
        and(
          eq(savedResources.userId, query.userId),
          search([savedResources.title], query.q),
          cursorAfter(savedResources.createdAt, savedResources.id, query.cursor),
        ),
      )
      .orderBy(desc(savedResources.createdAt), desc(savedResources.id))
      .limit(take);

    return rows.map((row) => ({
      kind: "resource",
      type: resourceType(row.resourceKind),
      id: row.id,
      title: row.title,
      curriculum: null,
      subject: null,
      classLevel: null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  async function listMarkingSchemes(query: WorkspaceQuery, take: number): Promise<WorkspaceItem[]> {
    if (query.curriculum !== undefined || query.classLevel !== undefined) {
      return [];
    }

    const rows = await db
      .select({
        id: savedMarkingSchemes.id,
        title: savedMarkingSchemes.name,
        subject: savedMarkingSchemes.subject,
        createdAt: savedMarkingSchemes.createdAt,
        updatedAt: savedMarkingSchemes.updatedAt,
      })
      .from(savedMarkingSchemes)
      .where(
        and(
          eq(savedMarkingSchemes.userId, query.userId),
          eqOrUndefined(savedMarkingSchemes.subject, query.subject),
          search([savedMarkingSchemes.name, savedMarkingSchemes.subject], query.q),
          cursorAfter(savedMarkingSchemes.createdAt, savedMarkingSchemes.id, query.cursor),
        ),
      )
      .orderBy(desc(savedMarkingSchemes.createdAt), desc(savedMarkingSchemes.id))
      .limit(take);

    return rows.map((row) => ({
      kind: "marking-scheme",
      type: "marking-scheme",
      id: row.id,
      title: row.title,
      curriculum: null,
      subject: row.subject,
      classLevel: null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  async function listVideos(query: WorkspaceQuery, take: number): Promise<WorkspaceItem[]> {
    // `video_jobs` has no curriculum, subject or class columns, so it cannot
    // satisfy those filters; omit it rather than return wrong rows.
    if (
      query.curriculum !== undefined ||
      query.subject !== undefined ||
      query.classLevel !== undefined
    ) {
      return [];
    }

    const rows = await db
      .select({
        id: videoJobs.id,
        title: videoJobs.title,
        createdAt: videoJobs.createdAt,
        updatedAt: videoJobs.updatedAt,
      })
      .from(videoJobs)
      .where(
        and(
          eq(videoJobs.userId, query.userId),
          eq(videoJobs.saved, true),
          search([videoJobs.title], query.q),
          cursorAfter(videoJobs.createdAt, videoJobs.id, query.cursor),
        ),
      )
      .orderBy(desc(videoJobs.createdAt), desc(videoJobs.id))
      .limit(take);

    return rows.map((row) => ({
      kind: "video",
      type: "video",
      id: row.id,
      title: row.title ?? "Untitled video",
      curriculum: null,
      subject: null,
      classLevel: null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  function wants(kind: WorkspaceKind, query: WorkspaceQuery): boolean {
    return query.kinds === undefined || query.kinds.includes(kind);
  }

  return {
    async list(query: WorkspaceQuery): Promise<WorkspaceListing> {
      const limit = Math.min(Math.max(query.limit, 1), MAX_LIMIT);
      const take = limit + 1;

      // Fetch one extra row per table: the global top `limit + 1` items are
      // always inside each table's own top `limit + 1` rows.
      const groups = await Promise.all([
        wants("lesson", query) ? listLessons(query, take) : Promise.resolve([]),
        wants("quiz", query) ? listQuizzes(query, take) : Promise.resolve([]),
        wants("assessment", query) ? listAssessments(query, take) : Promise.resolve([]),
        wants("resource", query) ? listResources(query, take) : Promise.resolve([]),
        wants("marking-scheme", query) ? listMarkingSchemes(query, take) : Promise.resolve([]),
        wants("video", query) ? listVideos(query, take) : Promise.resolve([]),
      ]);

      const items = groups.flat().sort(newestFirst);

      return {
        items: items.slice(0, limit),
        hasMore: items.length > limit,
      };
    },

    async remove(userId: string, kind: WorkspaceKind, id: string): Promise<boolean> {
      const owned = async (removed: { id: string }[]): Promise<boolean> => removed.length > 0;

      switch (kind) {
        case "lesson":
          return owned(
            await db
              .delete(savedLessons)
              .where(and(eq(savedLessons.id, id), eq(savedLessons.userId, userId)))
              .returning({ id: savedLessons.id }),
          );
        case "quiz":
          return owned(
            await db
              .delete(savedQuizzes)
              .where(and(eq(savedQuizzes.id, id), eq(savedQuizzes.userId, userId)))
              .returning({ id: savedQuizzes.id }),
          );
        case "assessment":
          return owned(
            await db
              .delete(savedAssessments)
              .where(and(eq(savedAssessments.id, id), eq(savedAssessments.userId, userId)))
              .returning({ id: savedAssessments.id }),
          );
        case "resource":
          return owned(
            await db
              .delete(savedResources)
              .where(and(eq(savedResources.id, id), eq(savedResources.userId, userId)))
              .returning({ id: savedResources.id }),
          );
        case "marking-scheme":
          return owned(
            await db
              .delete(savedMarkingSchemes)
              .where(and(eq(savedMarkingSchemes.id, id), eq(savedMarkingSchemes.userId, userId)))
              .returning({ id: savedMarkingSchemes.id }),
          );
        case "video":
          return owned(
            await db
              .delete(videoJobs)
              .where(and(eq(videoJobs.id, id), eq(videoJobs.userId, userId)))
              .returning({ id: videoJobs.id }),
          );
        default:
          return false;
      }
    },
  };
}

export type WorkspaceRepository = ReturnType<typeof createWorkspaceRepository>;

/** Newest first, with the id as a stable tie-break matching the SQL order. */
function newestFirst(a: WorkspaceItem, b: WorkspaceItem): number {
  const byDate = b.createdAt.getTime() - a.createdAt.getTime();
  if (byDate !== 0) {
    return byDate;
  }

  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/**
 * Maps `saved_resources.kind` (which can include legacy or future values) to
 * the stable web-facing type. Unknown resource kinds stay visible as a
 * generic `resource` instead of breaking the list.
 */
const RESOURCE_TYPES: Record<string, WorkspaceType> = {
  worksheet: "worksheet",
  slides: "slides",
  slide_deck: "slides",
  "slide-deck": "slides",
  rubric: "rubric",
  simplification: "simplification",
  simplified: "simplification",
  "simplified-text": "simplification",
  simplified_text: "simplification",
};

function resourceType(kind: string): WorkspaceType {
  return RESOURCE_TYPES[kind.trim().toLowerCase()] ?? "resource";
}

function eqOrUndefined(column: PgColumn, value: string | undefined): SQL | undefined {
  return value === undefined ? undefined : eq(column, value);
}

function search(columns: readonly PgColumn[], q: string | undefined): SQL | undefined {
  if (q === undefined) {
    return undefined;
  }

  const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;

  return or(...columns.map((column) => ilike(column, pattern)));
}

function cursorAfter(
  createdAt: PgColumn,
  id: PgColumn,
  cursor: WorkspaceCursor | undefined,
): SQL | undefined {
  if (cursor === undefined) {
    return undefined;
  }

  return or(
    lt(createdAt, cursor.createdAt),
    and(eq(createdAt, cursor.createdAt), lt(id, cursor.id)),
  );
}
