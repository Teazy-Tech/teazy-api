import { Router } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import type {
  QuotaReservation,
  QuotaReserveResult,
  QuotaStore,
} from "../db/repositories/quota.repository.js";
import { authenticate } from "./authenticate.js";
import { quota } from "./quota.js";

const asUser = authenticate({ verify: async () => ({ id: "user-1", claims: {} }) });
const reservation: QuotaReservation = {
  id: "reservation-1",
  userId: "user-1",
  kind: "lesson",
  periodStart: "2026-12-01",
};

function fakeStore(result: QuotaReserveResult = { reserved: true, reservation }) {
  return {
    reserve: vi.fn(async () => result),
    commit: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
  } satisfies QuotaStore;
}

function buildApp(store: QuotaStore, onRequest?: () => void) {
  const router = Router();
  router.post("/quota", asUser, quota("lesson", { store, limit: 1 }), (_req, res) => {
    onRequest?.();
    res.json({ data: { ok: true } });
  });
  router.post("/fail", asUser, quota("lesson", { store, limit: 1 }), () => {
    throw new Error("handler failed");
  });

  return createApp({ apiRouter: router });
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

describe("quota", () => {
  it("reserves before the handler and commits a successful response", async () => {
    const store = fakeStore();
    const onRequest = vi.fn();

    const res = await request(buildApp(store, onRequest))
      .post("/api/v1/quota")
      .set("Authorization", "Bearer test-token")
      .send({});

    await flush();

    expect(res.status).toBe(200);
    expect(onRequest).toHaveBeenCalledTimes(1);
    expect(store.reserve).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1", kind: "lesson", limit: 1 }),
    );
    expect(store.commit).toHaveBeenCalledWith(reservation);
    expect(store.release).not.toHaveBeenCalled();
  });

  it("releases the reservation when the handler fails", async () => {
    const store = fakeStore();

    const res = await request(buildApp(store))
      .post("/api/v1/fail")
      .set("Authorization", "Bearer test-token")
      .send({});

    await flush();

    expect(res.status).toBe(500);
    expect(store.commit).not.toHaveBeenCalled();
    expect(store.release).toHaveBeenCalledWith(reservation);
  });

  it("returns 429 QUOTA_EXCEEDED without running the handler", async () => {
    const store = fakeStore({
      reserved: false,
      used: 1,
      reservedCount: 0,
      limit: 1,
    });
    const onRequest = vi.fn();

    const res = await request(buildApp(store, onRequest))
      .post("/api/v1/quota")
      .set("Authorization", "Bearer test-token")
      .send({});

    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("QUOTA_EXCEEDED");
    expect(res.body.error.details).toMatchObject({ kind: "lesson", limit: 1, used: 1 });
    expect(onRequest).not.toHaveBeenCalled();
    expect(store.commit).not.toHaveBeenCalled();
    expect(store.release).not.toHaveBeenCalled();
  });

  it("returns 401 without a user and never reserves", async () => {
    const store = fakeStore();

    const res = await request(buildApp(store)).post("/api/v1/quota").send({});

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(store.reserve).not.toHaveBeenCalled();
  });
});
