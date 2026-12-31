import { Router, type RequestHandler } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.js";
import { createBillingController } from "./billing.controller.js";
import { CheckoutRequestSchema } from "./billing.schemas.js";
import type { BillingService } from "./billing.service.js";

export function createBillingRouter(
  billingService: BillingService,
  options: { authenticate?: RequestHandler } = {},
): Router {
  const auth = options.authenticate ?? authenticate();
  const controller = createBillingController(billingService);
  const router = Router();

  router.get("/plans", controller.listPlans);
  router.post(
    "/checkouts",
    auth,
    validate({ body: CheckoutRequestSchema }),
    controller.createCheckout,
  );
  router.get("/subscription", auth, controller.getSubscription);
  router.post("/subscription/cancel", auth, controller.cancelSubscription);
  router.post("/webhooks/paystack", controller.handlePaystackWebhook);
  router.post("/webhooks/flutterwave", controller.handleFlutterwaveWebhook);

  return router;
}
