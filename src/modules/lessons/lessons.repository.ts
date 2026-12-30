import { and, count, eq } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { lessonEdits, savedLessons } from "../../db/schema/index.js";

export type LessonRow = typeof savedLessons.$inferSelect;

export interface NewLesson {
  title: string;
  curriculum: string | null;
  subject: string;
  classLevel: string | null;
  topic: string;
  language: string;
  content: string;
}

export interface LessonEditRecord {
  beforeSource: "ai" | "teacher";
  diff: unknown[];
  insertedLines: number;
  deletedLines: number;
}

/** Saved lessons. Every query is scoped by the `userId` from the verified token. */
export function createLessonsRepository(db: Database) {
  return {
    async insert(userId: string, lesson: NewLesson): Promise<LessonRow> {
      const [row] = await db
        .insert(savedLessons)
        .values({ ...lesson, userId })
        .returning();
      if (row === undefined) throw new Error("saved_lessons insert returned no row");
      return row;
    },

    async find(userId: string, id: string): Promise<LessonRow | undefined> {
      const [row] = await db
        .select()
        .from(savedLessons)
        .where(and(eq(savedLessons.id, id), eq(savedLessons.userId, userId)));
      return row;
    },

    async countEdits(userId: string, lessonId: string): Promise<number> {
      const [row] = await db
        .select({ value: count() })
        .from(lessonEdits)
        .where(and(eq(lessonEdits.lessonId, lessonId), eq(lessonEdits.userId, userId)));
      return row?.value ?? 0;
    },

    /** Updates the lesson and records the edit in one transaction. */
    async update(
      userId: string,
      id: string,
      patch: { title?: string; content?: string },
      edit: LessonEditRecord | undefined,
    ): Promise<LessonRow | undefined> {
      return db.transaction(async (tx) => {
        const [row] = await tx
          .update(savedLessons)
          .set({ ...patch, updatedAt: new Date() })
          .where(and(eq(savedLessons.id, id), eq(savedLessons.userId, userId)))
          .returning();
        if (row === undefined) return undefined;
        if (edit !== undefined) {
          await tx.insert(lessonEdits).values({ ...edit, lessonId: id, userId });
        }
        return row;
      });
    },

    async listEdits(userId: string, lessonId: string) {
      return db
        .select()
        .from(lessonEdits)
        .where(and(eq(lessonEdits.lessonId, lessonId), eq(lessonEdits.userId, userId)))
        .orderBy(lessonEdits.createdAt);
    },

    async remove(userId: string, id: string): Promise<boolean> {
      const deleted = await db
        .delete(savedLessons)
        .where(and(eq(savedLessons.id, id), eq(savedLessons.userId, userId)))
        .returning({ id: savedLessons.id });
      return deleted.length > 0;
    },
  };
}

export type LessonsRepository = ReturnType<typeof createLessonsRepository>;
