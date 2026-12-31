import type { BillingRepository } from "./billing.repository.js";
import { PaystackAdapter, FlutterwaveAdapter } from "./gateways/index.js";
import type { CheckoutRequest, CheckoutResponse, PlanDto } from "./billing.types.js";

export const PLANS: PlanDto[] = [
  {
    id: "plan_free",
    name: "Free Plan",
    description: "Basic access for individual teachers.",
    priceNgn: 0,
    priceUsd: 0,
    interval: "monthly",
    features: ["10 lessons/month", "10 quizzes/month", "2 worksheets/month", "Basic support"],
  },
  {
    id: "plan_standard",
    name: "Standard Plan",
    description: "Unlimited AI lesson and quiz generations with video allowance.",
    priceNgn: 500000, // 5,000 NGN in minor units (kobo)
    priceUsd: 1000, // $10.00
    interval: "monthly",
    features: [
      "Unlimited lessons & quizzes",
      "20 video generations",
      "Priority generation speed",
      "PDF & Word downloads",
    ],
  },
  {
    id: "plan_pro",
    name: "Pro Plan",
    description: "Full suite with unlimited AI resources and advanced assessment grading.",
    priceNgn: 1500000, // 15,000 NGN in minor units
    priceUsd: 3000, // $30.00
    interval: "monthly",
    features: [
      "Everything in Standard",
      "1000 assessment grading credits",
      "Advanced rubric customization",
      "Dedicated support",
    ],
  },
];

export function createBillingService(billingRepo: BillingRepository) {
  const paystack = new PaystackAdapter();
  const flutterwave = new FlutterwaveAdapter();

  return {
    listPlans(): PlanDto[] {
      return PLANS;
    },

    async createCheckout(
      userId: string,
      _email: string,
      req: CheckoutRequest,
    ): Promise<CheckoutResponse> {
      const plan = PLANS.find((p) => p.id === req.planId);
      if (!plan) {
        throw new Error("Invalid plan ID");
      }

      const currency = req.currency ?? "NGN";
      const amount = currency === "USD" ? plan.priceUsd : plan.priceNgn;
      let promoCodeId: string | undefined;

      if (req.promoCode) {
        const promo = await billingRepo.findPromoCode(req.promoCode);
        if (!promo) {
          throw new Error("Invalid or inactive promo code");
        }
        if (promo.expiresAt && new Date(promo.expiresAt) < new Date()) {
          throw new Error("Promo code has expired");
        }
        promoCodeId = promo.id;
        if (promo.kind === "percent_off") {
          const discountPct = Number(promo.value);
          amount = Math.round(amount * (1 - discountPct / 100));
        } else if (promo.kind === "fixed_off") {
          const discountAmt = Number(promo.value);
          amount = Math.max(0, amount - discountAmt);
        }
      }

      const reference = `trx_${userId.slice(0, 8)}_${Date.now()}`;

      // Create payment record
      await billingRepo.createPayment({
        userId,
        paystackReference: reference,
        amountMinor: amount,
        currency,
        purpose: plan.id === "plan_pro" ? "sub_pro" : "sub_standard",
        promoCodeId,
        status: "pending",
      });

      const gatewayChoice = req.gateway === "flutterwave" ? "flutterwave" : "paystack";
      const authorizationUrl =
        gatewayChoice === "paystack"
          ? (
              await paystack.initialize({
                email,
                amount,
                currency,
                reference,
                callbackUrl: req.callbackUrl,
              })
            ).authorizationUrl
          : (
              await flutterwave.initialize({
                email,
                amount,
                currency,
                reference,
                callbackUrl: req.callbackUrl,
              })
            ).authorizationUrl;

      return {
        authorizationUrl,
        reference,
        gateway: req.gateway,
      };
    },

    async getSubscription(userId: string) {
      const sub = await billingRepo.findSubscription(userId);
      if (!sub) {
        return {
          id: "",
          plan: "free",
          status: "expired",
          currentPeriodEnd: null,
          gateway: null,
        };
      }
      return {
        id: sub.id,
        plan: sub.plan,
        status: sub.status,
        currentPeriodEnd: sub.currentPeriodEnd ? sub.currentPeriodEnd.toISOString() : null,
        gateway: sub.paystackSubscriptionCode ? "paystack" : null,
      };
    },

    async cancelSubscription(userId: string) {
      const sub = await billingRepo.upsertSubscription({
        userId,
        plan: "free",
        status: "canceled",
      });
      if (!sub) {
        throw new Error("Failed to cancel subscription");
      }
      return {
        id: sub.id,
        plan: sub.plan,
        status: sub.status,
        currentPeriodEnd: sub.currentPeriodEnd ? sub.currentPeriodEnd.toISOString() : null,
        gateway: null,
      };
    },

    async fulfillWebhook(
      gateway: "paystack" | "flutterwave",
      reference: string,
      status: "success" | "failed",
    ) {
      const payment = await billingRepo.findPaymentByReference(reference);
      if (!payment) {
        return { handled: false, reason: "Payment reference not found" };
      }
      if (payment.status === "success") {
        return { handled: true, reason: "Already fulfilled (idempotent)" };
      }

      await billingRepo.updatePaymentStatus(reference, status === "success" ? "success" : "failed");

      if (status === "success") {
        const planName = payment.purpose === "sub_pro" ? "pro" : "standard";
        const periodEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days
        await billingRepo.upsertSubscription({
          userId: payment.userId,
          plan: planName,
          status: "active",
          currentPeriodEnd: periodEnd,
        });

        if (payment.promoCodeId) {
          await billingRepo.recordPromoRedemption({
            promoCodeId: payment.promoCodeId,
            userId: payment.userId,
            paymentId: payment.id,
            purpose: payment.purpose,
          });
        }
      }

      return { handled: true, success: status === "success" };
    },
  };
}

export type BillingService = ReturnType<typeof createBillingService>;
