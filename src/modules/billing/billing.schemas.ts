import { z } from "zod";
import { ErrorEnvelopeSchema, registry } from "../../openapi/registry.js";

export const PlanSchema = registry.register(
  "Plan",
  z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    priceNgn: z.number(),
    priceUsd: z.number(),
    interval: z.enum(["monthly", "yearly"]),
    features: z.array(z.string()),
  }),
);

export const PlansListResponseSchema = registry.register(
  "PlansListResponse",
  z.object({
    data: z.array(PlanSchema),
  }),
);

export const CheckoutRequestSchema = registry.register(
  "CheckoutRequest",
  z.object({
    planId: z.string().min(1),
    gateway: z.enum(["paystack", "flutterwave"]),
    currency: z.enum(["NGN", "USD", "GHS", "KES"]).optional().default("NGN"),
    promoCode: z.string().optional(),
    callbackUrl: z.string().url().optional(),
  }),
);

export const CheckoutResponseSchema = registry.register(
  "CheckoutResponse",
  z.object({
    authorizationUrl: z.string().url(),
    reference: z.string(),
    gateway: z.enum(["paystack", "flutterwave"]),
  }),
);

export const SubscriptionResponseSchema = registry.register(
  "SubscriptionResponse",
  z.object({
    id: z.string(),
    plan: z.string(),
    status: z.enum(["active", "canceled", "expired", "past_due"]),
    currentPeriodEnd: z.string().nullable(),
    gateway: z.string().nullable(),
  }),
);

registry.registerPath({
  method: "get",
  path: "/plans",
  operationId: "listPlans",
  tags: ["billing"],
  summary: "List available billing plans.",
  description: "Returns the available subscription plans with pricing in NGN and USD.",
  responses: {
    200: {
      description: "List of plans",
      content: { "application/json": { schema: PlansListResponseSchema } },
    },
  },
});

registry.registerPath({
  method: "post",
  path: "/checkouts",
  operationId: "createCheckout",
  tags: ["billing"],
  summary: "Initialize a payment checkout session.",
  description:
    "Creates a checkout session with Paystack or Flutterwave and returns the authorization URL.",
  security: [{ bearerAuth: [] }],
  request: {
    body: {
      content: { "application/json": { schema: CheckoutRequestSchema } },
    },
  },
  responses: {
    200: {
      description: "Checkout initialized successfully",
      content: { "application/json": { schema: CheckoutResponseSchema } },
    },
    400: {
      description: "Validation error or invalid plan/promo",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    401: {
      description: "Unauthorized",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

registry.registerPath({
  method: "get",
  path: "/subscription",
  operationId: "getSubscription",
  tags: ["billing"],
  summary: "Get current signed-in user's subscription.",
  description: "Returns the active subscription details for the authenticated user.",
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: "Subscription details",
      content: { "application/json": { schema: SubscriptionResponseSchema } },
    },
    401: {
      description: "Unauthorized",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

registry.registerPath({
  method: "post",
  path: "/subscription/cancel",
  operationId: "cancelSubscription",
  tags: ["billing"],
  summary: "Cancel current active subscription.",
  description: "Cancels the active subscription for the authenticated user.",
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: "Subscription successfully canceled",
      content: { "application/json": { schema: SubscriptionResponseSchema } },
    },
    401: {
      description: "Unauthorized",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});
