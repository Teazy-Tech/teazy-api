import { and, desc, eq } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { savedQuizzes } from "../../db/schema/index.js";

export type QuizRow = typeof savedQuizzes.$inferSelect;

export interface NewQuiz {
  title: string;
  curriculum: string | null;
  subject: string;
  classLevel: string;
  topic: string | null;
  language: string;
  quiz: unknown;
}

/** Saved quizzes. Every query is scoped by the `userId` from the verified token. */
export function createQuizzesRepository(db: Database) {
  const owned = (userId: string, id: string) =>
    and(eq(savedQuizzes.id, id), eq(savedQuizzes.userId, userId));

  return {
    async insert(userId: string, quiz: NewQuiz): Promise<QuizRow> {
      const [row] = await db
        .insert(savedQuizzes)
        .values({ ...quiz, userId })
        .returning();
      if (row === undefined) throw new Error("saved_quizzes insert returned no row");
      return row;
    },

    async list(userId: string): Promise<QuizRow[]> {
      return db
        .select()
        .from(savedQuizzes)
        .where(eq(savedQuizzes.userId, userId))
        .orderBy(desc(savedQuizzes.createdAt));
    },

    async find(userId: string, id: string): Promise<QuizRow | undefined> {
      const [row] = await db.select().from(savedQuizzes).where(owned(userId, id));
      return row;
    },

    async update(
      userId: string,
      id: string,
      patch: { title?: string; quiz?: unknown },
    ): Promise<QuizRow | undefined> {
      const [row] = await db
        .update(savedQuizzes)
        .set({ ...patch, updatedAt: new Date() })
        .where(owned(userId, id))
        .returning();
      return row;
    },

    async remove(userId: string, id: string): Promise<boolean> {
      const deleted = await db
        .delete(savedQuizzes)
        .where(owned(userId, id))
        .returning({ id: savedQuizzes.id });
      return deleted.length > 0;
    },
  };
}

export type QuizzesRepository = ReturnType<typeof createQuizzesRepository>;
