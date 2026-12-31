import type { Request, Response } from "express";
import type { BillingService } from "./billing.service.js";
import { PaystackAdapter, FlutterwaveAdapter } from "./gateways/index.js";

export function createBillingController(billingService: BillingService) {
  const paystack = new PaystackAdapter();
  const flutterwave = new FlutterwaveAdapter();

  return {
    listPlans(_req: Request, res: Response) {
      const plans = billingService.listPlans();
      res.json({ data: plans });
    },

    async createCheckout(req: Request, res: Response) {
      const user = (req as Request & { user?: { id: string; email?: string } }).user;
      if (!user) {
        return res.status(401).json({ error: { message: "Unauthorized" } });
      }

      try {
        const result = await billingService.createCheckout(
          user.id,
          user.email || "teacher@teazy.app",
          req.body,
        );
        res.json(result);
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : "Unknown error";
        res.status(400).json({ error: { message } });
      }
    },

    async getSubscription(req: Request, res: Response) {
      const user = (req as Request & { user?: { id: string } }).user;
      if (!user) {
        return res.status(401).json({ error: { message: "Unauthorized" } });
      }

      const subscription = await billingService.getSubscription(user.id);
      res.json(subscription);
    },

    async cancelSubscription(req: Request, res: Response) {
      const user = (req as Request & { user?: { id: string } }).user;
      if (!user) {
        return res.status(401).json({ error: { message: "Unauthorized" } });
      }

      const subscription = await billingService.cancelSubscription(user.id);
      res.json(subscription);
    },

    async handlePaystackWebhook(req: Request, res: Response) {
      const signature = req.headers["x-paystack-signature"] as string;
      const rawBody = JSON.stringify(req.body);

      if (!signature || !paystack.verifySignature(rawBody, signature)) {
        return res.status(401).json({ error: { message: "Invalid signature" } });
      }

      const event = req.body;
      if (event.event === "charge.success") {
        const reference = event.data.reference;
        await billingService.fulfillWebhook("paystack", reference, "success");
      }

      res.json({ received: true });
    },

    async handleFlutterwaveWebhook(req: Request, res: Response) {
      const signature = req.headers["verif-hash"] as string;
      const rawBody = JSON.stringify(req.body);

      if (!signature || !flutterwave.verifySignature(rawBody, signature)) {
        return res.status(401).json({ error: { message: "Invalid signature" } });
      }

      const event = req.body;
      if (event.event === "charge.completed" && event.data.status === "successful") {
        const reference = event.data.tx_ref;
        await billingService.fulfillWebhook("flutterwave", reference, "success");
      }

      res.json({ received: true });
    },
  };
}
