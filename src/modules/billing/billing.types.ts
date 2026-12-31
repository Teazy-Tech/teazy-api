export type GatewayType = "paystack" | "flutterwave";

export interface PlanDto {
  id: string;
  name: string;
  description: string;
  priceNgn: number;
  priceUsd: number;
  interval: "monthly" | "yearly";
  features: string[];
}

export interface CheckoutRequest {
  planId: string;
  gateway: GatewayType;
  currency?: "NGN" | "USD" | "GHS" | "KES";
  promoCode?: string;
  callbackUrl?: string;
}

export interface CheckoutResponse {
  authorizationUrl: string;
  reference: string;
  gateway: GatewayType;
}

export interface WebhookEventPayload {
  eventId: string;
  gateway: GatewayType;
  eventType: string;
  rawBody: string;
  signature: string;
}
