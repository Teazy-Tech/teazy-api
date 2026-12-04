import { sql } from "drizzle-orm";
import {
  boolean,
  foreignKey,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { usersInAuth } from "./auth.js";
import { appRoleEnum, countryCodeEnum } from "./enums.js";

export const profiles = pgTable(
  "profiles",
  {
    id: uuid("id").primaryKey(),
    displayName: text("display_name"),
    country: countryCodeEnum("country").notNull().default("NG"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    phone: text("phone"),
    fullName: text("full_name"),
  },
  (table) => [
    foreignKey({
      columns: [table.id],
      foreignColumns: [usersInAuth.id],
      name: "profiles_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("Users view own profile", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(auth.uid() = id)`,
    }),
    pgPolicy("Users insert own profile", {
      as: "permissive",
      for: "insert",
      to: ["authenticated"],
    }),
    pgPolicy("Users update own profile", {
      as: "permissive",
      for: "update",
      to: ["authenticated"],
    }),
  ],
).enableRLS();

export const userRoles = pgTable(
  "user_roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    role: appRoleEnum("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [usersInAuth.id],
      name: "user_roles_user_id_fkey",
    }).onDelete("cascade"),
    unique("user_roles_user_id_role_key").on(table.userId, table.role),
    pgPolicy("Users view own roles", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
    }),
    pgPolicy("Admins manage roles", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
    }),
  ],
).enableRLS();

export const featureFlags = pgTable(
  "feature_flags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    flag: text("flag").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("feature_flags_user_id_flag_key").on(table.userId, table.flag),
    pgPolicy("Users read own flags", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
    }),
  ],
).enableRLS();
