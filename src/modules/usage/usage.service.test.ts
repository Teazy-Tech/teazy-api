import { describe, expect, it } from "vitest";
import type { Subscription, UsageRepository } from "./usage.repository.js";
import { createUsageService } from "./usage.service.js";

const NOW = new Date("2026-12-10T12:00:00Z");

function repo(
  options: {
    subscription?: Partial<Subscription>;
    counts?: Record<string, number>;
    writingLastMonth?: number;
    uploads?: number;
    video?: number;
    pack?: number;
  } = {},
): UsageRepository {
  const subscription =
    options.subscription === undefined ? undefined : ({ ...options.subscription } as Subscription);
  return {
    findSubscription: async () => subscription,
    featureCounts: async (_user, periodStart) =>
      new Map(Object.entries(periodStart === "2026-12-01" ? (options.counts ?? {}) : {})),
    videoCredits: async () => options.video ?? 0,
    assessmentCredits: async () => options.pack ?? 0,
    assessmentUploads: async () => options.uploads ?? 0,
  };
}

const service = (r: UsageRepository) => createUsageService({ repository: r, now: () => NOW });

describe("usage service", () => {
  it("gives a user with no subscription the free allowances", async () => {
    const usage = await service(
      repo({ counts: { lesson: 7, quiz: 10, writing: 1 }, video: 2 }),
    ).getUsage("u");

    expect(usage.plan).toBe("free");
    expect(usage.features.lesson).toEqual({ used: 7, limit: 10, remaining: 3 });
    expect(usage.features.quiz).toEqual({ used: 10, limit: 10, remaining: 0 });
    expect(usage.features.worksheet).toEqual({ used: 0, limit: 2, remaining: 2 });
    expect(usage.features.video).toEqual({ used: 0, limit: 1, remaining: 1, credits: 2 });
    expect(usage.assessment).toMatchObject({ used: 1, limit: 2, remaining: 1 });
  });

  it("resets on the first of the next month, in UTC", async () => {
    const usage = await service(repo()).getUsage("u");
    expect(usage.features.periodStart).toBe("2026-12-01");
    expect(usage.features.resetsAt).toBe("2027-01-01T00:00:00.000Z");
    expect(usage.assessment.periodStart).toBe("2026-12-01");
    expect(usage.assessment.resetsAt).toBe("2027-01-01T00:00:00.000Z");
  });

  it("never reports a negative remaining when usage is over the limit", async () => {
    const usage = await service(repo({ counts: { lesson: 14 } })).getUsage("u");
    expect(usage.features.lesson).toEqual({ used: 14, limit: 10, remaining: 0 });
  });

  it("reports Teazy AI Pro as unlimited (null), with 20 videos and 40 scripts", async () => {
    const usage = await service(
      repo({
        subscription: {
          status: "active",
          plan: "standard",
          currentPeriodEnd: new Date("2027-01-05T00:00:00Z"),
        },
        counts: { lesson: 40, video: 3 },
        uploads: 12,
        pack: 5,
      }),
    ).getUsage("u");

    expect(usage.plan).toBe("standard");
    expect(usage.features.lesson).toEqual({ used: 40, limit: null, remaining: null });
    expect(usage.features.video).toEqual({ used: 3, limit: 20, remaining: 17, credits: 0 });
    expect(usage.assessment).toMatchObject({
      used: 12,
      limit: 40,
      remaining: 28,
      packRemaining: 5,
    });
    expect(usage.assessment.resetsAt).toBe("2027-01-01T00:00:00.000Z");
  });

  it("anchors Assessment Pro to 30 days before the subscription ends, and reports legacy pro_monthly as pro", async () => {
    const usage = await service(
      repo({
        subscription: {
          status: "active",
          plan: "pro_monthly",
          currentPeriodEnd: new Date("2026-12-25T00:00:00Z"),
        },
        uploads: 100,
      }),
    ).getUsage("u");

    expect(usage.plan).toBe("pro");
    expect(usage.assessment).toMatchObject({
      periodStart: "2026-11-25",
      resetsAt: "2026-12-25T00:00:00.000Z",
      used: 100,
      limit: 1000,
      remaining: 900,
    });
  });

  it.each([
    ["canceled", "2027-01-05T00:00:00Z"],
    ["expired", "2027-01-05T00:00:00Z"],
    ["active", "2026-12-01T00:00:00Z"],
  ] as const)("treats a %s subscription ending %s as free", async (status, end) => {
    const usage = await service(
      repo({ subscription: { status, plan: "standard", currentPeriodEnd: new Date(end) } }),
    ).getUsage("u");
    expect(usage.plan).toBe("free");
    expect(usage.features.lesson.limit).toBe(10);
  });

  it("keeps an active subscription with no end date", async () => {
    const usage = await service(
      repo({ subscription: { status: "active", plan: "standard", currentPeriodEnd: null } }),
    ).getUsage("u");
    expect(usage.plan).toBe("standard");
  });
});
