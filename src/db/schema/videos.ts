import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const videoJobs = pgTable(
  "video_jobs",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id").notNull(),
    status: text("status").notNull().default("queued"),
    storagePath: text("storage_path"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    title: text("title"),
    sceneIndex: integer("scene_index"),
    saved: boolean("saved").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  () => [
    pgPolicy("own video jobs", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
    }),
  ],
).enableRLS();

export const videoCredits = pgTable(
  "video_credits",
  {
    userId: uuid("user_id").primaryKey(),
    remaining: integer("remaining").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  () => [
    pgPolicy("Users read own video credits", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
    }),
    check("video_credits_remaining_check", sql`remaining >= 0`),
  ],
).enableRLS();
