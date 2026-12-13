import { describe, expect, it, vi } from "vitest";
import type { QuotaReservation, QuotaStore, Subscription } from "./usage.repository.js";
import { createGenerationQuota } from "./usage.quota.js";

const NOW = new Date("2026-12-10T12:00:00Z");
const reservation: QuotaReservation = {
  id: "r1",
  userId: "u",
  kind: "lesson",
  periodStart: "2026-12-01",
};

function setup(options: { subscription?: Partial<Subscription>; reserved?: boolean } = {}) {
  const store = {
    reserve: vi.fn(async () =>
      options.reserved === false
        ? ({ reserved: false, used: 10, reservedCount: 0, limit: 10 } as const)
        : ({ reserved: true, reservation } as const),
    ),
    commit: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
  } satisfies QuotaStore;
  const subscription =
    options.subscription === undefined ? undefined : (options.subscription as Subscription);
  const quota = createGenerationQuota({
    store,
    repository: { findSubscription: async () => subscription },
    now: () => NOW,
  });
  return { store, quota };
}

describe("generation quota", () => {
  it("reserves against the Free limit for this calendar month", async () => {
    const { store, quota } = setup();
    expect(await quota.reserve("u", "lesson")).not.toBeNull();
    expect(store.reserve).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u",
        kind: "lesson",
        periodStart: "2026-12-01",
        limit: 10,
      }),
    );
  });

  it("uses each feature's own Free limit", async () => {
    const { store, quota } = setup();
    await quota.reserve("u", "worksheet");
    await quota.reserve("u", "slides");
    expect(store.reserve).toHaveBeenNthCalledWith(1, expect.objectContaining({ limit: 2 }));
    expect(store.reserve).toHaveBeenNthCalledWith(2, expect.objectContaining({ limit: 2 }));
  });

  it("returns null when the allowance is used up", async () => {
    expect(await setup({ reserved: false }).quota.reserve("u", "lesson")).toBeNull();
  });

  it("commits and releases through the store", async () => {
    const { store, quota } = setup();
    const held = await quota.reserve("u", "lesson");
    await held?.commit();
    await held?.release();
    expect(store.commit).toHaveBeenCalledWith(reservation);
    expect(store.release).toHaveBeenCalledWith(reservation);
  });

  it("does not limit or count a paid plan, as the legacy functions did", async () => {
    const { store, quota } = setup({
      subscription: {
        status: "active",
        plan: "standard",
        currentPeriodEnd: new Date("2027-01-05"),
      },
    });
    const held = await quota.reserve("u", "lesson");
    expect(held).not.toBeNull();
    await held?.commit();
    expect(store.reserve).not.toHaveBeenCalled();
    expect(store.commit).not.toHaveBeenCalled();
  });

  it("limits again once a subscription has expired", async () => {
    const { store, quota } = setup({
      subscription: {
        status: "active",
        plan: "standard",
        currentPeriodEnd: new Date("2026-12-01"),
      },
    });
    await quota.reserve("u", "quiz");
    expect(store.reserve).toHaveBeenCalledWith(expect.objectContaining({ limit: 10 }));
  });
});
