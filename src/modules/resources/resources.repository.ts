import { and, desc, eq } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { savedResources } from "../../db/schema/index.js";

export type ResourceRow = typeof savedResources.$inferSelect;

export interface NewResource {
  kind: string;
  title: string;
  content: string;
  metadata: Record<string, string>;
}

/** Saved resources. Every query is scoped by the `userId` from the verified token. */
export function createResourcesRepository(db: Database) {
  const owned = (userId: string, id: string) =>
    and(eq(savedResources.id, id), eq(savedResources.userId, userId));

  return {
    async insert(userId: string, resource: NewResource): Promise<ResourceRow> {
      const [row] = await db
        .insert(savedResources)
        .values({ ...resource, userId })
        .returning();
      if (row === undefined) throw new Error("saved_resources insert returned no row");
      return row;
    },

    async list(userId: string, kind?: string): Promise<ResourceRow[]> {
      const scope = eq(savedResources.userId, userId);
      return db
        .select()
        .from(savedResources)
        .where(kind === undefined ? scope : and(scope, eq(savedResources.kind, kind)))
        .orderBy(desc(savedResources.createdAt));
    },

    async find(userId: string, id: string): Promise<ResourceRow | undefined> {
      const [row] = await db.select().from(savedResources).where(owned(userId, id));
      return row;
    },

    async update(
      userId: string,
      id: string,
      patch: { title?: string; content?: string },
    ): Promise<ResourceRow | undefined> {
      const [row] = await db
        .update(savedResources)
        .set({ ...patch, updatedAt: new Date() })
        .where(owned(userId, id))
        .returning();
      return row;
    },

    async remove(userId: string, id: string): Promise<boolean> {
      const deleted = await db
        .delete(savedResources)
        .where(owned(userId, id))
        .returning({ id: savedResources.id });
      return deleted.length > 0;
    },
  };
}

export type ResourcesRepository = ReturnType<typeof createResourcesRepository>;
