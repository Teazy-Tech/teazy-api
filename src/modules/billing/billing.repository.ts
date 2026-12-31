import { and, eq } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { subscriptions, payments, promoCodes, promoRedemptions } from "../../db/schema/index.js";

export function createBillingRepository(db: Database) {
  return {
    async findSubscription(userId: string) {
      return db.query.subscriptions.findFirst({
        where: eq(subscriptions.userId, userId),
      });
    },

    async upsertSubscription(data: {
      userId: string;
      plan: string;
      status: "active" | "canceled" | "expired" | "past_due";
      currentPeriodEnd?: Date | null;
      paystackCustomerCode?: string;
      paystackSubscriptionCode?: string;
    }) {
      const existing = await this.findSubscription(data.userId);
      if (existing) {
        const [updated] = await db
          .update(subscriptions)
          .set({
            plan: data.plan,
            status: data.status,
            currentPeriodEnd: data.currentPeriodEnd ?? existing.currentPeriodEnd,
            paystackCustomerCode: data.paystackCustomerCode ?? existing.paystackCustomerCode,
            paystackSubscriptionCode:
              data.paystackSubscriptionCode ?? existing.paystackSubscriptionCode,
            updatedAt: new Date(),
          })
          .where(eq(subscriptions.userId, data.userId))
          .returning();
        return updated;
      } else {
        const [created] = await db
          .insert(subscriptions)
          .values({
            userId: data.userId,
            plan: data.plan,
            status: data.status,
            currentPeriodEnd: data.currentPeriodEnd,
            paystackCustomerCode: data.paystackCustomerCode,
            paystackSubscriptionCode: data.paystackSubscriptionCode,
          })
          .returning();
        return created;
      }
    },

    async createPayment(data: {
      userId: string;
      paystackReference: string;
      amountMinor: number;
      currency: string;
      purpose: string;
      promoCodeId?: string;
      status?: string;
      metadata?: Record<string, unknown>;
    }) {
      const [payment] = await db
        .insert(payments)
        .values({
          userId: data.userId,
          paystackReference: data.paystackReference,
          amountMinor: data.amountMinor,
          currency: data.currency,
          purpose: data.purpose,
          promoCodeId: data.promoCodeId,
          status: data.status || "pending",
          metadata: data.metadata,
        })
        .returning();
      return payment;
    },

    async findPaymentByReference(reference: string) {
      return db.query.payments.findFirst({
        where: eq(payments.paystackReference, reference),
      });
    },

    async updatePaymentStatus(reference: string, status: string) {
      const [updated] = await db
        .update(payments)
        .set({ status, updatedAt: new Date() })
        .where(eq(payments.paystackReference, reference))
        .returning();
      return updated;
    },

    async findPromoCode(code: string) {
      return db.query.promoCodes.findFirst({
        where: and(eq(promoCodes.code, code), eq(promoCodes.active, true)),
      });
    },

    async recordPromoRedemption(data: {
      promoCodeId: string;
      userId: string;
      paymentId?: string;
      purpose?: string;
    }) {
      const [redemption] = await db
        .insert(promoRedemptions)
        .values({
          promoCodeId: data.promoCodeId,
          userId: data.userId,
          paymentId: data.paymentId,
          purpose: data.purpose,
        })
        .onConflictDoNothing()
        .returning();
      return redemption;
    },
  };
}

export type BillingRepository = ReturnType<typeof createBillingRepository>;
