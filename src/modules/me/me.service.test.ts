import { describe, expect, it, vi } from "vitest";
import type { MeRepository, Profile } from "./me.repository.js";
import { createMeService } from "./me.service.js";

const profile: Profile = {
  id: "user-1",
  displayName: "Ada",
  country: "NG",
  createdAt: new Date("2026-12-01T00:00:00.000Z"),
  updatedAt: new Date("2026-12-02T00:00:00.000Z"),
  phone: null,
  fullName: null,
};

function fakeRepository(overrides: Partial<MeRepository> = {}): MeRepository {
  const base: MeRepository = {
    findProfile: async () => profile,
    findRoles: async () => [{ role: "user" as const }],
    updateProfile: vi.fn(async (_userId: string, patch: { displayName?: string }) => ({
      ...profile,
      ...patch,
    })),
  };

  return { ...base, ...overrides };
}

describe("me service", () => {
  it("returns the profile with the email from the token and the highest role", async () => {
    const service = createMeService({
      repository: fakeRepository({
        findRoles: async () => [{ role: "user" }, { role: "admin" }],
      }),
    });

    await expect(
      service.getProfile({ userId: "user-1", email: "ada@example.com" }),
    ).resolves.toEqual({
      id: "user-1",
      email: "ada@example.com",
      displayName: "Ada",
      role: "admin",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    });
  });

  it("defaults to the user role when no role is granted", async () => {
    const service = createMeService({
      repository: fakeRepository({ findRoles: async () => [] }),
    });

    await expect(service.getProfile({ userId: "user-1" })).resolves.toMatchObject({
      email: null,
      role: "user",
    });
  });

  it("throws NOT_FOUND when the profile does not exist", async () => {
    const service = createMeService({
      repository: fakeRepository({ findProfile: async () => undefined }),
    });

    await expect(service.getProfile({ userId: "missing" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("updates only displayName and returns the refreshed profile", async () => {
    const repository = fakeRepository();
    const service = createMeService({ repository });

    await expect(
      service.updateProfile(
        { userId: "user-1", email: "ada@example.com" },
        { displayName: "Ada Lovelace" },
      ),
    ).resolves.toMatchObject({ displayName: "Ada Lovelace", role: "user" });

    expect(repository.updateProfile).toHaveBeenCalledWith("user-1", {
      displayName: "Ada Lovelace",
    });
  });

  it("throws NOT_FOUND when updating a profile that does not exist", async () => {
    const service = createMeService({
      repository: fakeRepository({ updateProfile: async () => undefined }),
    });

    await expect(
      service.updateProfile({ userId: "missing" }, { displayName: "Nobody" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
