import { and, asc, count, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import {
  assessmentFlags,
  assessmentHumanMarks,
  assessmentPageImages,
  assessmentReviews,
  assessmentScriptPages,
  assessmentScripts,
  assessmentScriptTransitions,
} from "../../db/schema/index.js";
import type { ReviewFlag, FlagSource } from "./assessments.flags.js";
import type { MarkReviewEntry } from "./assessments.state.js";

export type ScriptRow = typeof assessmentScripts.$inferSelect;
export type PageRow = typeof assessmentScriptPages.$inferSelect;
export type FlagRow = typeof assessmentFlags.$inferSelect;
export type ReviewRow = typeof assessmentReviews.$inferSelect;
export type HumanMarksRow = typeof assessmentHumanMarks.$inferSelect;

export type NewScript = Omit<
  typeof assessmentScripts.$inferInsert,
  "id" | "userId" | "state" | "createdAt" | "updatedAt"
>;

export type JobError = NonNullable<PageRow["readError"]>;

/** A page as uploaded, before it is read. */
export interface NewPendingPage {
  mimeType: string;
  bytes: Uint8Array;
  sourcePage: number | null;
  width: number | null;
  height: number | null;
}

/** The outcome of reading one page: its text, or why it could not be read. */
export type PageReading =
  | {
      status: "read" | "unreadable";
      mimeType: string;
      ocrText: string | null;
      secondReading: string | null;
      unreadableReason: string | null;
    }
  | { readError: JobError };

/** The state changes a script needs for its pages, worked out inside the write. */
export type PageChanges = (state: string, pages: PageRow[]) => StateChange[];

export interface ScriptCursor {
  createdAt: Date;
  id: string;
}

export interface StateChange {
  from: string;
  to: string;
  event: string;
}

export interface ScriptSummaryRow {
  script: ScriptRow;
  flagCount: number;
}

/**
 * Single-script marking (AI-14). Every query is scoped by the `userId` from
 * the verified token. A state change is written only if the script is still
 * in the state the service read, and is logged in the same transaction, so
 * two requests can never both move a script on.
 */
export function createAssessmentsRepository(db: Database) {
  type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

  async function applyChanges(
    tx: Tx,
    userId: string,
    scriptId: string,
    changes: StateChange[],
    actorId: string | null,
    extra: Partial<typeof assessmentScripts.$inferInsert> = {},
  ): Promise<boolean> {
    const first = changes[0];
    const last = changes.at(-1);
    if (first === undefined || last === undefined) {
      if (Object.keys(extra).length > 0) {
        await tx
          .update(assessmentScripts)
          .set({ ...extra, updatedAt: new Date() })
          .where(and(eq(assessmentScripts.id, scriptId), eq(assessmentScripts.userId, userId)));
      }
      return true;
    }
    const updated = await tx
      .update(assessmentScripts)
      .set({ ...extra, state: last.to, updatedAt: new Date() })
      .where(
        and(
          eq(assessmentScripts.id, scriptId),
          eq(assessmentScripts.userId, userId),
          eq(assessmentScripts.state, first.from),
        ),
      )
      .returning({ id: assessmentScripts.id });
    if (updated.length === 0) return false;
    await tx.insert(assessmentScriptTransitions).values(
      changes.map((change) => ({
        scriptId,
        userId,
        fromState: change.from,
        toState: change.to,
        event: change.event,
        actorId,
      })),
    );
    return true;
  }

  async function replaceFlags(
    tx: Tx,
    userId: string,
    scriptId: string,
    sources: FlagSource[],
    flags: ReviewFlag[],
  ) {
    await tx
      .delete(assessmentFlags)
      .where(
        and(
          eq(assessmentFlags.scriptId, scriptId),
          eq(assessmentFlags.userId, userId),
          inArray(assessmentFlags.source, sources),
        ),
      );
    if (flags.length > 0) {
      await tx.insert(assessmentFlags).values(flags.map((flag) => ({ ...flag, scriptId, userId })));
    }
  }

  async function pagesOf(tx: Tx, userId: string, scriptId: string): Promise<PageRow[]> {
    return tx
      .select()
      .from(assessmentScriptPages)
      .where(
        and(eq(assessmentScriptPages.scriptId, scriptId), eq(assessmentScriptPages.userId, userId)),
      )
      .orderBy(asc(assessmentScriptPages.position));
  }

  /** Moves the script to the state its pages call for and rewrites the page flags. */
  async function settle(
    tx: Tx,
    userId: string,
    scriptId: string,
    changes: PageChanges,
    flags: (pages: PageRow[]) => ReviewFlag[],
    actorId: string | null,
  ): Promise<boolean> {
    const [script] = await tx
      .select({ state: assessmentScripts.state })
      .from(assessmentScripts)
      .where(and(eq(assessmentScripts.id, scriptId), eq(assessmentScripts.userId, userId)))
      .for("update");
    if (script === undefined) return false;
    const pages = await pagesOf(tx, userId, scriptId);
    if (!(await applyChanges(tx, userId, scriptId, changes(script.state, pages), actorId))) {
      return false;
    }
    await replaceFlags(tx, userId, scriptId, ["reading", "photo", "page_order"], flags(pages));
    return true;
  }

  async function storeImage(tx: Tx, userId: string, pageId: string, page: NewPendingPage) {
    const bytes = Buffer.from(page.bytes.buffer, page.bytes.byteOffset, page.bytes.byteLength);
    await tx
      .insert(assessmentPageImages)
      .values({ pageId, userId, mimeType: page.mimeType, bytes })
      .onConflictDoUpdate({
        target: assessmentPageImages.pageId,
        set: { mimeType: page.mimeType, bytes, createdAt: new Date() },
      });
  }

  const rolledBack =
    <T>(value: T) =>
    (error: unknown) => {
      if (isRollback(error)) return value;
      throw error;
    };

  return {
    async insertScript(userId: string, script: NewScript): Promise<ScriptRow> {
      const [row] = await db
        .insert(assessmentScripts)
        .values({ ...script, userId })
        .returning();
      if (row === undefined) throw new Error("assessment_scripts insert returned no row");
      return row;
    },

    /** Newest first, `limit` at a time; `hasMore` says whether another page follows. */
    async listScripts(
      userId: string,
      options: { state?: string; cursor?: ScriptCursor; limit: number },
    ): Promise<{ rows: ScriptSummaryRow[]; hasMore: boolean }> {
      const flagCounts = db
        .select({ scriptId: assessmentFlags.scriptId, value: count().as("value") })
        .from(assessmentFlags)
        .where(and(eq(assessmentFlags.userId, userId), isNull(assessmentFlags.resolvedAt)))
        .groupBy(assessmentFlags.scriptId)
        .as("flag_counts");
      const rows = await db
        .select({ script: assessmentScripts, flagCount: flagCounts.value })
        .from(assessmentScripts)
        .leftJoin(flagCounts, eq(flagCounts.scriptId, assessmentScripts.id))
        .where(
          and(
            eq(assessmentScripts.userId, userId),
            options.state === undefined ? undefined : eq(assessmentScripts.state, options.state),
            options.cursor === undefined
              ? undefined
              : or(
                  lt(assessmentScripts.createdAt, options.cursor.createdAt),
                  and(
                    eq(assessmentScripts.createdAt, options.cursor.createdAt),
                    lt(assessmentScripts.id, options.cursor.id),
                  ),
                ),
          ),
        )
        .orderBy(desc(assessmentScripts.createdAt), desc(assessmentScripts.id))
        .limit(options.limit + 1);
      return {
        rows: rows
          .slice(0, options.limit)
          .map((row) => ({ script: row.script, flagCount: Number(row.flagCount ?? 0) })),
        hasMore: rows.length > options.limit,
      };
    },

    async findScript(userId: string, id: string): Promise<ScriptRow | undefined> {
      const [row] = await db
        .select()
        .from(assessmentScripts)
        .where(and(eq(assessmentScripts.id, id), eq(assessmentScripts.userId, userId)));
      return row;
    },

    async deleteScript(userId: string, id: string): Promise<boolean> {
      const rows = await db
        .delete(assessmentScripts)
        .where(and(eq(assessmentScripts.id, id), eq(assessmentScripts.userId, userId)))
        .returning({ id: assessmentScripts.id });
      return rows.length > 0;
    },

    async findDetails(userId: string, scriptId: string) {
      const scoped = <T extends { scriptId: unknown; userId: unknown }>(table: T) =>
        and(
          eq(table.scriptId as typeof assessmentFlags.scriptId, scriptId),
          eq(table.userId as typeof assessmentFlags.userId, userId),
        );
      const [pages, flags, reviews, human] = await Promise.all([
        db
          .select()
          .from(assessmentScriptPages)
          .where(scoped(assessmentScriptPages))
          .orderBy(asc(assessmentScriptPages.position)),
        db
          .select()
          .from(assessmentFlags)
          .where(and(scoped(assessmentFlags), isNull(assessmentFlags.resolvedAt)))
          .orderBy(asc(assessmentFlags.createdAt)),
        db
          .select()
          .from(assessmentReviews)
          .where(scoped(assessmentReviews))
          .orderBy(asc(assessmentReviews.createdAt)),
        db.select().from(assessmentHumanMarks).where(scoped(assessmentHumanMarks)),
      ]);
      return { pages, flags, reviews, humanMarks: human[0] };
    },

    async listPages(userId: string, scriptId: string): Promise<PageRow[]> {
      return db
        .select()
        .from(assessmentScriptPages)
        .where(
          and(
            eq(assessmentScriptPages.scriptId, scriptId),
            eq(assessmentScriptPages.userId, userId),
          ),
        )
        .orderBy(asc(assessmentScriptPages.position));
    },

    /** Adds pending pages at the end, with their files. Null when the script moved on. */
    async addPendingPages(input: {
      userId: string;
      scriptId: string;
      pages: NewPendingPage[];
      changes: PageChanges;
      flags: (pages: PageRow[]) => ReviewFlag[];
    }): Promise<PageRow[] | null> {
      const { userId, scriptId } = input;
      return db
        .transaction(async (tx) => {
          const [last] = await tx
            .select({
              position: sql<number>`coalesce(max(${assessmentScriptPages.position}), 0)`,
              uploads: sql<number>`coalesce(max(${assessmentScriptPages.uploadPosition}), 0)`,
            })
            .from(assessmentScriptPages)
            .where(
              and(
                eq(assessmentScriptPages.scriptId, scriptId),
                eq(assessmentScriptPages.userId, userId),
              ),
            );
          const created: PageRow[] = [];
          for (const [index, page] of input.pages.entries()) {
            const [row] = await tx
              .insert(assessmentScriptPages)
              .values({
                scriptId,
                userId,
                status: "pending",
                mimeType: page.mimeType,
                sourcePage: page.sourcePage,
                width: page.width,
                height: page.height,
                position: Number(last?.position ?? 0) + index + 1,
                uploadPosition: Number(last?.uploads ?? 0) + index + 1,
              })
              .returning();
            if (row === undefined) tx.rollback();
            await storeImage(tx, userId, row!.id, page);
            created.push(row!);
          }
          if (!(await settle(tx, userId, scriptId, input.changes, input.flags, userId))) {
            tx.rollback();
          }
          return created;
        })
        .catch(rolledBack(null));
    },

    /** Puts a page back to pending with a new file. Null when the page or script moved on. */
    async resetPage(input: {
      userId: string;
      scriptId: string;
      pageId: string;
      page: NewPendingPage;
      changes: PageChanges;
      flags: (pages: PageRow[]) => ReviewFlag[];
    }): Promise<PageRow | null> {
      const { userId, scriptId, page } = input;
      return db
        .transaction(async (tx) => {
          const [row] = await tx
            .update(assessmentScriptPages)
            .set({
              status: "pending",
              mimeType: page.mimeType,
              sourcePage: page.sourcePage,
              width: page.width,
              height: page.height,
              ocrText: null,
              secondReading: null,
              confirmedText: null,
              unreadableReason: null,
              readError: null,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(assessmentScriptPages.id, input.pageId),
                eq(assessmentScriptPages.scriptId, scriptId),
                eq(assessmentScriptPages.userId, userId),
              ),
            )
            .returning();
          if (row === undefined) tx.rollback();
          await storeImage(tx, userId, row!.id, page);
          if (!(await settle(tx, userId, scriptId, input.changes, input.flags, userId))) {
            tx.rollback();
          }
          return row!;
        })
        .catch(rolledBack(null));
    },

    /**
     * Saves a reading, only if the page is still the pending upload it was
     * read from (`since` is its updatedAt then), so a newer photo wins.
     */
    async saveReading(input: {
      userId: string;
      scriptId: string;
      pageId: string;
      since: Date;
      reading: PageReading;
      changes: PageChanges;
      flags: (pages: PageRow[]) => ReviewFlag[];
    }): Promise<boolean> {
      const { userId, scriptId } = input;
      return db
        .transaction(async (tx) => {
          const set =
            "readError" in input.reading
              ? { readError: input.reading.readError }
              : { ...input.reading, readError: null };
          const updated = await tx
            .update(assessmentScriptPages)
            .set({ ...set, updatedAt: new Date() })
            .where(
              and(
                eq(assessmentScriptPages.id, input.pageId),
                eq(assessmentScriptPages.scriptId, scriptId),
                eq(assessmentScriptPages.userId, userId),
                eq(assessmentScriptPages.status, "pending"),
                eq(assessmentScriptPages.updatedAt, input.since),
              ),
            )
            .returning({ id: assessmentScriptPages.id });
          if (updated.length === 0) return false;
          if (!(await settle(tx, userId, scriptId, input.changes, input.flags, null))) {
            tx.rollback();
          }
          return true;
        })
        .catch(rolledBack(false));
    },

    /**
     * Marks pages still pending since before `before`, with no error yet, as
     * failed readings. Returns how many. The page stays pending for a retry.
     */
    async failStalePages(input: {
      userId: string;
      scriptId: string;
      before: Date;
      error: JobError;
    }): Promise<number> {
      const rows = await db
        .update(assessmentScriptPages)
        .set({ readError: input.error })
        .where(
          and(
            eq(assessmentScriptPages.scriptId, input.scriptId),
            eq(assessmentScriptPages.userId, input.userId),
            eq(assessmentScriptPages.status, "pending"),
            isNull(assessmentScriptPages.readError),
            lt(assessmentScriptPages.updatedAt, input.before),
          ),
        )
        .returning({ id: assessmentScriptPages.id });
      return rows.length;
    },

    async pageImage(
      userId: string,
      scriptId: string,
      pageId: string,
    ): Promise<{ mimeType: string; bytes: Uint8Array } | undefined> {
      const [row] = await db
        .select({ mimeType: assessmentPageImages.mimeType, bytes: assessmentPageImages.bytes })
        .from(assessmentPageImages)
        .innerJoin(assessmentScriptPages, eq(assessmentScriptPages.id, assessmentPageImages.pageId))
        .where(
          and(
            eq(assessmentPageImages.pageId, pageId),
            eq(assessmentPageImages.userId, userId),
            eq(assessmentScriptPages.scriptId, scriptId),
          ),
        );
      return row;
    },

    async removePage(input: {
      userId: string;
      scriptId: string;
      pageId: string;
      changes: (remaining: PageRow[]) => StateChange[];
      flags: (remaining: PageRow[]) => ReviewFlag[];
    }): Promise<boolean> {
      const { userId, scriptId } = input;
      return db.transaction(async (tx) => {
        const removed = await tx
          .delete(assessmentScriptPages)
          .where(
            and(
              eq(assessmentScriptPages.id, input.pageId),
              eq(assessmentScriptPages.scriptId, scriptId),
              eq(assessmentScriptPages.userId, userId),
            ),
          )
          .returning({ id: assessmentScriptPages.id });
        if (removed.length === 0) return false;
        const remaining = await tx
          .select()
          .from(assessmentScriptPages)
          .where(
            and(
              eq(assessmentScriptPages.scriptId, scriptId),
              eq(assessmentScriptPages.userId, userId),
            ),
          )
          .orderBy(asc(assessmentScriptPages.position));
        await renumber(
          tx,
          remaining.map((page) => page.id),
        );
        const renumbered = remaining.map((page, index) => ({ ...page, position: index + 1 }));
        if (!(await applyChanges(tx, userId, scriptId, input.changes(renumbered), userId))) {
          tx.rollback();
        }
        await replaceFlags(
          tx,
          userId,
          scriptId,
          ["reading", "photo", "page_order"],
          input.flags(renumbered),
        );
        return true;
      });
    },

    /** Applies the teacher's page order and corrections, then moves the script on. */
    async confirm(input: {
      userId: string;
      scriptId: string;
      pageOrder: string[];
      corrections: { pageId: string; text: string }[];
      changes: StateChange[];
    }): Promise<boolean> {
      const { userId, scriptId } = input;
      return db.transaction(async (tx) => {
        await renumber(tx, input.pageOrder);
        for (const correction of input.corrections) {
          await tx
            .update(assessmentScriptPages)
            .set({ confirmedText: correction.text, updatedAt: new Date() })
            .where(
              and(
                eq(assessmentScriptPages.id, correction.pageId),
                eq(assessmentScriptPages.scriptId, scriptId),
                eq(assessmentScriptPages.userId, userId),
              ),
            );
        }
        const moved = await applyChanges(tx, userId, scriptId, input.changes, userId, {
          pageOrderConfirmedAt: new Date(),
        });
        if (!moved) tx.rollback();
        await tx
          .update(assessmentFlags)
          .set({ resolvedAt: new Date() })
          .where(
            and(
              eq(assessmentFlags.scriptId, scriptId),
              eq(assessmentFlags.userId, userId),
              eq(assessmentFlags.source, "page_order"),
            ),
          );
        return true;
      });
    },

    /** A state change with optional column updates and, for marking, new marking flags. */
    async changeState(input: {
      userId: string;
      scriptId: string;
      changes: StateChange[];
      actorId: string | null;
      set?: Partial<typeof assessmentScripts.$inferInsert>;
      markingFlags?: ReviewFlag[];
    }): Promise<boolean> {
      return db
        .transaction(async (tx) => {
          const moved = await applyChanges(
            tx,
            input.userId,
            input.scriptId,
            input.changes,
            input.actorId,
            input.set,
          );
          if (!moved) tx.rollback();
          if (input.markingFlags !== undefined) {
            await replaceFlags(tx, input.userId, input.scriptId, ["marking"], input.markingFlags);
          }
          return true;
        })
        .catch((error: unknown) => {
          if (isRollback(error)) return false;
          throw error;
        });
    },

    /** Saves changed marks and their review entries together. */
    async saveMarkChanges(input: {
      userId: string;
      scriptId: string;
      state: string;
      marking: unknown;
      total: number;
      entries: MarkReviewEntry[];
    }): Promise<boolean> {
      return db.transaction(async (tx) => {
        const updated = await tx
          .update(assessmentScripts)
          .set({ marking: input.marking, total: input.total, updatedAt: new Date() })
          .where(
            and(
              eq(assessmentScripts.id, input.scriptId),
              eq(assessmentScripts.userId, input.userId),
              eq(assessmentScripts.state, input.state),
            ),
          )
          .returning({ id: assessmentScripts.id });
        if (updated.length === 0) return false;
        if (input.entries.length > 0) {
          await tx.insert(assessmentReviews).values(
            input.entries.map((entry) => ({
              scriptId: input.scriptId,
              userId: input.userId,
              reviewerId: entry.reviewerId,
              questionId: entry.questionId,
              oldAwarded: entry.oldAwarded,
              newAwarded: entry.newAwarded,
              reason: entry.reason,
              createdAt: new Date(entry.changedAt),
            })),
          );
        }
        return true;
      });
    },

    async upsertHumanMarks(
      userId: string,
      scriptId: string,
      marks: {
        examiner: string | null;
        total: number;
        perQuestion: { questionId: string; awarded: number }[];
      },
    ): Promise<HumanMarksRow> {
      const [row] = await db
        .insert(assessmentHumanMarks)
        .values({ ...marks, scriptId, userId })
        .onConflictDoUpdate({
          target: assessmentHumanMarks.scriptId,
          set: { ...marks, updatedAt: new Date() },
        })
        .returning();
      if (row === undefined) throw new Error("assessment_human_marks upsert returned no row");
      return row;
    },
  };

  /** Sets positions 1..n in the given order, through negatives to keep the unique key happy. */
  async function renumber(tx: Tx, pageIds: string[]) {
    for (const [index, id] of pageIds.entries()) {
      await tx
        .update(assessmentScriptPages)
        .set({ position: -(index + 1) })
        .where(eq(assessmentScriptPages.id, id));
    }
    for (const [index, id] of pageIds.entries()) {
      await tx
        .update(assessmentScriptPages)
        .set({ position: index + 1 })
        .where(eq(assessmentScriptPages.id, id));
    }
  }
}

function isRollback(error: unknown): boolean {
  return error instanceof Error && error.name === "TransactionRollbackError";
}

export type AssessmentsRepository = ReturnType<typeof createAssessmentsRepository>;
