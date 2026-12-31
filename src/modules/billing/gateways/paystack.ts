import crypto from "crypto";

export interface GatewayCheckoutOptions {
  email: string;
  amount: number; // minor units (kobo/cents)
  currency: string;
  reference: string;
  callbackUrl?: string;
  metadata?: Record<string, unknown>;
}

export class PaystackAdapter {
  private secretKey: string;

  constructor(secretKey = process.env.PAYSTACK_SECRET_KEY || "sk_test_mock") {
    this.secretKey = secretKey;
  }

  async initialize(
    options: GatewayCheckoutOptions,
  ): Promise<{ authorizationUrl: string; reference: string }> {
    // In production or tests without real keys, return mock or call API
    if (this.secretKey.startsWith("sk_test_mock") || !process.env.PAYSTACK_SECRET_KEY) {
      return {
        authorizationUrl: `https://checkout.paystack.com/mock-${options.reference}`,
        reference: options.reference,
      };
    }

    const res = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: options.email,
        amount: options.amount,
        currency: options.currency,
        reference: options.reference,
        callback_url: options.callbackUrl,
        metadata: options.metadata,
      }),
    });

    const data = (await res.json()) as {
      status?: boolean;
      message?: string;
      data?: {
        authorization_url?: string;
        reference?: string;
      };
    };
    if (!data.status) {
      const message = typeof data.message === "string" ? data.message : "Unknown error";
      throw new Error(`Paystack initialization failed: ${message}`);
    }

    return {
      authorizationUrl: data.data?.authorization_url ?? "",
      reference: data.data?.reference ?? options.reference,
    };
  }

  verifySignature(rawBody: string, signature: string): boolean {
    const hash = crypto.createHmac("sha512", this.secretKey).update(rawBody).digest("hex");
    return hash === signature;
  }
}
