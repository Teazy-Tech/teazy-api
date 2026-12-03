import { sql } from "drizzle-orm";
import {
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { usersInAuth } from "./auth.js";
import {
  paymentPurposeEnum,
  paymentStatusEnum,
  promoKindEnum,
  subscriptionStatusEnum,
} from "./enums.js";

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    status: subscriptionStatusEnum("status").notNull().default("expired"),
    plan: text("plan").notNull().default("pro_monthly"),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    paystackSubscriptionCode: text("paystack_subscription_code"),
    paystackCustomerCode: text("paystack_customer_code"),
    paystackEmailToken: text("paystack_email_token"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [usersInAuth.id],
      name: "subscriptions_user_id_fkey",
    }).onDelete("cascade"),
    unique("subscriptions_user_id_key").on(table.userId),
    pgPolicy("Users view own subscription", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
    }),
    pgPolicy("Admins view all subscriptions", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
    }),
  ],
).enableRLS();

export const entitlements = pgTable(
  "entitlements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    lessonHash: text("lesson_hash").notNull(),
    kind: text("kind").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_entitlements_user").on(table.userId, table.lessonHash),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [usersInAuth.id],
      name: "entitlements_user_id_fkey",
    }).onDelete("cascade"),
    unique("entitlements_user_id_lesson_hash_kind_key").on(
      table.userId,
      table.lessonHash,
      table.kind,
    ),
    pgPolicy("Users view own entitlements", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
    }),
  ],
).enableRLS();

export const assessmentCredits = pgTable(
  "assessment_credits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    remaining: integer("remaining").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [usersInAuth.id],
      name: "assessment_credits_user_id_fkey",
    }).onDelete("cascade"),
    unique("assessment_credits_user_id_key").on(table.userId),
    pgPolicy("Users view own credits", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
    }),
  ],
).enableRLS();

export const promoCodes = pgTable(
  "promo_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull(),
    kind: promoKindEnum("kind").notNull(),
    value: numeric("value").notNull().default("0"),
    currency: text("currency"),
    appliesTo: text("applies_to")
      .array()
      .notNull()
      .default(
        sql`ARRAY['download_pdf','download_docx','edit_unlock','assessment_pack_6','assessment_pack_11','subscription']::text[]`,
      ),
    maxUses: integer("max_uses"),
    usedCount: integer("used_count").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    active: boolean("active").notNull().default(true),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("promo_codes_code_key").on(table.code),
    pgPolicy("Admins manage promo codes", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`has_role(auth.uid(), 'admin'::app_role)`,
      withCheck: sql`has_role(auth.uid(), 'admin'::app_role)`,
    }),
  ],
).enableRLS();

export const promoRedemptions = pgTable(
  "promo_redemptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    promoCodeId: uuid("promo_code_id").notNull(),
    userId: uuid("user_id").notNull(),
    paymentId: uuid("payment_id"),
    purpose: paymentPurposeEnum("purpose"),
    featureUnlocked: text("feature_unlocked"),
    redeemedAt: timestamp("redeemed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_promo_redemptions_code").on(table.promoCodeId),
    index("idx_promo_redemptions_user").on(table.userId),
    uniqueIndex("promo_redemptions_code_user_uniq").on(table.promoCodeId, table.userId),
    foreignKey({
      columns: [table.promoCodeId],
      foreignColumns: [promoCodes.id],
      name: "promo_redemptions_promo_code_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [usersInAuth.id],
      name: "promo_redemptions_user_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("Users view own redemptions", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
    }),
    pgPolicy("Admins view all redemptions", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
    }),
  ],
).enableRLS();

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    paystackReference: text("paystack_reference").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    purpose: paymentPurposeEnum("purpose").notNull(),
    lessonHash: text("lesson_hash"),
    promoCodeId: uuid("promo_code_id"),
    status: paymentStatusEnum("status").notNull().default("pending"),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_payments_status").on(table.status),
    index("idx_payments_user").on(table.userId, table.createdAt.desc()),
    foreignKey({
      columns: [table.promoCodeId],
      foreignColumns: [promoCodes.id],
      name: "payments_promo_code_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [usersInAuth.id],
      name: "payments_user_id_fkey",
    }).onDelete("cascade"),
    unique("payments_paystack_reference_key").on(table.paystackReference),
    pgPolicy("Users view own payments", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
    }),
    pgPolicy("Admins view all payments", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
    }),
  ],
).enableRLS();

export const appSettings = pgTable(
  "app_settings",
  {
    key: text("key").primaryKey(),
    value: jsonb("value").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  () => [
    pgPolicy("Anyone can read app settings", {
      as: "permissive",
      for: "select",
      to: ["anon", "authenticated"],
      using: sql`true`,
    }),
    pgPolicy("Admins manage app settings", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
    }),
  ],
).enableRLS();
