import crypto from "crypto";
import type { GatewayCheckoutOptions } from "./paystack.js";

export class FlutterwaveAdapter {
  private secretKey: string;

  constructor(secretKey = process.env.FLUTTERWAVE_SECRET_KEY || "FLWSECK_TEST-mock") {
    this.secretKey = secretKey;
  }

  async initialize(
    options: GatewayCheckoutOptions & { customerName?: string },
  ): Promise<{ authorizationUrl: string; reference: string }> {
    if (this.secretKey.startsWith("FLWSECK_TEST-mock") || !process.env.FLUTTERWAVE_SECRET_KEY) {
      return {
        authorizationUrl: `https://checkout.flutterwave.com/mock-${options.reference}`,
        reference: options.reference,
      };
    }

    const res = await fetch("https://api.flutterwave.com/v3/payments", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        tx_ref: options.reference,
        amount: options.amount / 100, // Flutterwave usually takes major units unless specified
        currency: options.currency,
        redirect_url: options.callbackUrl,
        customer: {
          email: options.email,
          name: options.customerName || "Customer",
        },
        meta: options.metadata,
      }),
    });

    const data = (await res.json()) as {
      status?: string;
      message?: string;
      data?: {
        link?: string;
      };
    };
    if (data.status !== "success") {
      throw new Error(`Flutterwave initialization failed: ${data.message || "Unknown error"}`);
    }

    return {
      authorizationUrl: data.data?.link ?? "",
      reference: options.reference,
    };
  }

  verifySignature(rawBody: string, signature: string): boolean {
    const hash = crypto.createHmac("sha256", this.secretKey).update(rawBody).digest("hex");
    return hash === signature;
  }
}
