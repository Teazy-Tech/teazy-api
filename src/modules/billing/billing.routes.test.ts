import { describe, it, expect, vi, beforeEach } from "vitest";
import express, { type Request, type Response } from "express";
import request from "supertest";
import { createBillingModule } from "./index.js";

describe("Billing Routes", () => {
  let app: express.Express;
  let mockDb: Record<string, unknown>;

  beforeEach(() => {
    mockDb = {
      query: {
        subscriptions: {
          findFirst: vi.fn().mockResolvedValue(null),
        },
        promoCodes: {
          findFirst: vi.fn().mockResolvedValue(null),
        },
        payments: {
          findFirst: vi.fn().mockResolvedValue(null),
        },
      },
      insert: vi.fn().mockImplementation((_table) => ({
        values: vi.fn().mockImplementation((val) => ({
          returning: vi.fn().mockResolvedValue([
            {
              id: "sub_123",
              userId: val.userId || "user_1",
              plan: val.plan || "standard",
              status: val.status || "active",
              currentPeriodEnd: val.currentPeriodEnd || null,
            },
          ]),
        })),
      })),
      update: vi.fn().mockImplementation((_table) => ({
        set: vi.fn().mockImplementation((val) => ({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([
              {
                id: "sub_123",
                userId: "user_1",
                plan: val.plan || "standard",
                status: val.status || "active",
                currentPeriodEnd: val.currentPeriodEnd || null,
              },
            ]),
          }),
        })),
      })),
    };

    const billingModule = createBillingModule(mockDb as never, {
      authenticate: (_req: Request, _res: Response, next: () => void) => {
        (_req as Request & { user?: unknown }).user = { id: "user_1", email: "teacher@teazy.app" };
        next();
      },
    });

    app = express();
    app.use(express.json());
    app.use("/api/v1", billingModule);
  });

  it("GET /api/v1/plans returns available plans", async () => {
    const res = await request(app).get("/api/v1/plans");
    expect(res.status).toBe(200);
    expect(res.body.data).toBeInstanceOf(Array);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(res.body.data[0]).toHaveProperty("id");
  });

  it("POST /api/v1/checkouts initializes a checkout session", async () => {
    const res = await request(app)
      .post("/api/v1/checkouts")
      .send({ planId: "plan_standard", gateway: "paystack" });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("authorizationUrl");
    expect(res.body).toHaveProperty("reference");
  });

  it("GET /api/v1/subscription returns user subscription", async () => {
    const res = await request(app).get("/api/v1/subscription");
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("status");
  });

  it("POST /api/v1/subscription/cancel cancels subscription", async () => {
    const res = await request(app).post("/api/v1/subscription/cancel");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("canceled");
  });
});
