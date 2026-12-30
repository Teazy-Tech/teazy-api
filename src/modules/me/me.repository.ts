import { eq } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { profiles, userRoles } from "../../db/schema/index.js";

export type Profile = typeof profiles.$inferSelect;
export type ProfilePatch = Partial<Pick<Profile, "displayName">>;

/**
 * Reference repository (README §6, API-03). Queries only: no HTTP, no business
 * rules. `db` is injected so integration tests can pass a disposable database,
 * and every query filters by the `userId` taken from the verified JWT.
 */
export function createMeRepository(db: Database) {
  return {
    findProfile(userId: string): Promise<Profile | undefined> {
      return db.query.profiles.findFirst({
        where: eq(profiles.id, userId),
      });
    },

    /**
     * Creates the default profile row if signup did not (e.g. a user created
     * outside the legacy trigger). Existing rows are returned untouched, so
     * reads never bump `updated_at`; `onConflictDoNothing` handles two
     * concurrent first reads.
     */
    async createProfile(userId: string): Promise<Profile> {
      const [created] = await db
        .insert(profiles)
        .values({ id: userId })
        .onConflictDoNothing()
        .returning();

      if (created !== undefined) {
        return created;
      }

      const existing = await db.query.profiles.findFirst({
        where: eq(profiles.id, userId),
      });

      if (existing === undefined) {
        throw new Error("profiles insert returned no row");
      }

      return existing;
    },

    async findRoles(userId: string) {
      return db
        .select({ role: userRoles.role })
        .from(userRoles)
        .where(eq(userRoles.userId, userId));
    },

    async updateProfile(userId: string, patch: ProfilePatch): Promise<Profile | undefined> {
      const [updated] = await db
        .update(profiles)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(profiles.id, userId))
        .returning();

      return updated;
    },
  };
}

export type MeRepository = ReturnType<typeof createMeRepository>;
