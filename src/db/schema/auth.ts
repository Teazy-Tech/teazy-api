import { pgSchema, uuid } from "drizzle-orm/pg-core";

/**
 * Supabase owns the `auth` schema. Only the `users` primary key is modelled so
 * the public tables can declare their foreign keys; identities themselves are
 * read through Supabase Auth, never through this table.
 */
export const authSchema = pgSchema("auth");

export const usersInAuth = authSchema.table("users", {
  id: uuid("id").primaryKey(),
});
