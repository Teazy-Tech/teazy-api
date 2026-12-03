import { pgEnum } from "drizzle-orm/pg-core";

export const appRoleEnum = pgEnum("app_role", ["admin", "user"]);

export const subscriptionStatusEnum = pgEnum("subscription_status", [
  "active",
  "canceled",
  "expired",
  "past_due",
]);

export const paymentStatusEnum = pgEnum("payment_status", [
  "pending",
  "success",
  "failed",
  "abandoned",
]);

export const paymentPurposeEnum = pgEnum("payment_purpose", [
  "download_pdf",
  "download_docx",
  "edit_unlock",
  "assessment_pack_6",
  "assessment_pack_11",
  "subscription",
  "sub_standard",
  "sub_pro",
  "assessment_pack_5",
  "assessment_pack_10",
  "assessment_pack_30",
  "video_pack_4",
  "assessment_pack_500",
]);

export const promoKindEnum = pgEnum("promo_kind", [
  "free_access",
  "percent_off",
  "fixed_off",
  "bonus_assessments",
  "pro_days",
]);

export const countryCodeEnum = pgEnum("country_code", ["NG", "GH", "KE", "OTHER"]);
