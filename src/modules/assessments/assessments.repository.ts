import { and, asc, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import {
  assessmentFlags,
  assessmentHumanMarks,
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

export interface NewPage {
  status: "read" | "unreadable";
  mimeType: string;
  ocrText: string | null;
  secondReading: string | null;
  unreadableReason: string | null;
  width: number | null;
  height: number | null;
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

  return {
    async insertScript(userId: string, script: NewScript): Promise<ScriptRow> {
      const [row] = await db
        .insert(assessmentScripts)
        .values({ ...script, userId })
        .returning();
      if (row === undefined) throw new Error("assessment_scripts insert returned no row");
      return row;
    },

    async listScripts(userId: string): Promise<ScriptSummaryRow[]> {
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
        .where(eq(assessmentScripts.userId, userId))
        .orderBy(desc(assessmentScripts.createdAt), desc(assessmentScripts.id))
        .limit(200);
      return rows.map((row) => ({ script: row.script, flagCount: Number(row.flagCount ?? 0) }));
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

    /**
     * Adds a page at the end, or replaces one in place, then writes the page
     * flags and the state changes. False when the script moved on meanwhile.
     */
    async savePage(input: {
      userId: string;
      scriptId: string;
      page: NewPage;
      replacePageId?: string;
      changes: StateChange[];
      flags: (pages: PageRow[]) => ReviewFlag[];
    }): Promise<{ page: PageRow } | null> {
      const { userId, scriptId } = input;
      return db.transaction(async (tx) => {
        let page: PageRow | undefined;
        if (input.replacePageId === undefined) {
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
          [page] = await tx
            .insert(assessmentScriptPages)
            .values({
              ...input.page,
              scriptId,
              userId,
              position: Number(last?.position ?? 0) + 1,
              uploadPosition: Number(last?.uploads ?? 0) + 1,
            })
            .returning();
        } else {
          [page] = await tx
            .update(assessmentScriptPages)
            .set({ ...input.page, confirmedText: null, updatedAt: new Date() })
            .where(
              and(
                eq(assessmentScriptPages.id, input.replacePageId),
                eq(assessmentScriptPages.scriptId, scriptId),
                eq(assessmentScriptPages.userId, userId),
              ),
            )
            .returning();
        }
        if (page === undefined) return null;
        if (!(await applyChanges(tx, userId, scriptId, input.changes, userId))) {
          tx.rollback();
        }
        const pages = await tx
          .select()
          .from(assessmentScriptPages)
          .where(
            and(
              eq(assessmentScriptPages.scriptId, scriptId),
              eq(assessmentScriptPages.userId, userId),
            ),
          )
          .orderBy(asc(assessmentScriptPages.position));
        await replaceFlags(
          tx,
          userId,
          scriptId,
          ["reading", "photo", "page_order"],
          input.flags(pages),
        );
        return { page };
      });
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
