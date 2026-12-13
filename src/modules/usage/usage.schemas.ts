import { z } from "zod";
import { errorResponses, registry } from "../../openapi/registry.js";

/**
 * `GET /usage`: every monthly allowance in one response, replacing the legacy
 * `get_feature_usage` and `get_my_assessment_quota` RPCs.
 *
 * Unlimited is `null` (legacy used -1), so clients never do arithmetic on a
 * sentinel value.
 */
export const UsagePlanSchema = registry.register(
  "UsagePlan",
  z
    .enum(["free", "standard", "pro"])
    .describe(
      "Active plan: Free, Teazy AI Pro (`standard`) or Assessment Pro (`pro`). Legacy `pro_monthly` is reported as `pro`.",
    ),
);

export const AllowanceSchema = registry.register(
  "Allowance",
  z.object({
    used: z.int().min(0).describe("Uses counted in the current period."),
    limit: z.int().min(0).nullable().describe("Uses allowed per period; `null` = unlimited."),
    remaining: z
      .int()
      .min(0)
      .nullable()
      .describe("`limit - used`, never below 0; `null` = unlimited."),
  }),
);

export const VideoAllowanceSchema = registry.register(
  "VideoAllowance",
  AllowanceSchema.extend({
    credits: z
      .int()
      .min(0)
      .describe("Purchased video credits left, usable beyond the monthly limit."),
  }),
);

export const FeatureUsageSchema = registry.register(
  "FeatureUsage",
  z
    .object({
      periodStart: z.iso.date().describe("First day of the current calendar month (UTC)."),
      resetsAt: z.iso.datetime().describe("When these counters reset: start of next month."),
      lesson: AllowanceSchema,
      quiz: AllowanceSchema,
      worksheet: AllowanceSchema,
      slides: AllowanceSchema,
      video: VideoAllowanceSchema,
    })
    .describe("Generation allowances, counted per calendar month."),
);

export const AssessmentUsageSchema = registry.register(
  "AssessmentUsage",
  z
    .object({
      periodStart: z.iso
        .date()
        .describe(
          "Start of the assessment period: the calendar month, or for Assessment Pro the 30 days before the subscription's period end.",
        ),
      resetsAt: z.iso.datetime(),
      used: z.int().min(0).describe("Scripts uploaded for marking in this period."),
      limit: z.int().min(0).describe("Free 2, Teazy AI Pro 40, Assessment Pro 1000."),
      remaining: z.int().min(0),
      packRemaining: z.int().min(0).describe("Purchased assessment credits left."),
    })
    .describe("Writing-assessment uploads, counted per assessment period."),
);

export const UsageSchema = registry.register(
  "Usage",
  z.object({
    plan: UsagePlanSchema,
    features: FeatureUsageSchema,
    assessment: AssessmentUsageSchema,
  }),
);

export const UsageResponseSchema = registry.register(
  "UsageResponse",
  z.object({ data: UsageSchema }),
);

registry.registerPath({
  method: "get",
  path: "/usage",
  operationId: "getUsage",
  tags: ["usage"],
  summary: "Get the current user's plan and every monthly allowance.",
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: "The signed-in user's plan, allowances and what's used.",
      content: { "application/json": { schema: UsageResponseSchema } },
    },
    401: errorResponses[401],
  },
});

export type Usage = z.infer<typeof UsageSchema>;
