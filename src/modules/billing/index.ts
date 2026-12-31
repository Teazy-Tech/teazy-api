import { Router } from "express";
import type { Database } from "../../db/client.js";
import { createBillingRepository } from "./billing.repository.js";
import { createBillingRouter } from "./billing.routes.js";
import { createBillingService } from "./billing.service.js";

export function createBillingModule(db: Database, options: { authenticate?: any } = {}): Router {
  const billingRepo = createBillingRepository(db);
  const billingService = createBillingService(db, billingRepo);
  return createBillingRouter(billingService, options);
}

export { createBillingRepository, createBillingService };
