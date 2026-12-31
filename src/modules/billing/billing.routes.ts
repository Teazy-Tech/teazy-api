import { Router, type RequestHandler } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.js";
import type { BillingController } from "./billing.controller.js";
import { CheckoutRequestSchema } from "./billing.schemas.js";

export interface BillingRouterOptions {
  controller: BillingController;
  authenticate?: RequestHandler;
}

export function createBillingRouter(options: BillingRouterOptions): Router {
  const auth = options.authenticate ?? authenticate();
  const { controller } = options;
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
