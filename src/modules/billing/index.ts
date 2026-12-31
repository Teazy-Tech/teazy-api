import { Router, type RequestHandler } from "express";
import { createBillingController } from "./billing.controller.js";
import { createBillingRepository } from "./billing.repository.js";
import { createBillingRouter } from "./billing.routes.js";
import { createBillingService } from "./billing.service.js";

export function createBillingModule(
  database: Parameters<typeof createBillingRepository>[0],
  options: { authenticate?: RequestHandler } = {},
): Router {
  const billingRepo = createBillingRepository(database);
  const billingService = createBillingService(billingRepo);
  return createBillingRouter({
    controller: createBillingController(billingService),
    authenticate: options.authenticate,
  });
}

export { createBillingRepository, createBillingService };
