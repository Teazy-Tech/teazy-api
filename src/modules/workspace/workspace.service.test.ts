import { describe, expect, it, vi } from "vitest";
import { AppError } from "../../core/errors.js";
import type { WorkspaceItem, WorkspaceRepository } from "./workspace.repository.js";
import { createWorkspaceService } from "./workspace.service.js";

const item: WorkspaceItem = {
  kind: "lesson",
  type: "lesson",
  id: "11111111-1111-4111-8111-111111111111",
  title: "Fractions",
  curriculum: "nigeria-nerdc",
  subject: "Mathematics",
  classLevel: "SS 2",
  createdAt: new Date("2026-12-02T00:00:00.000Z"),
  updatedAt: new Date("2026-12-02T00:00:00.000Z"),
};

function fakeRepository(overrides: Partial<WorkspaceRepository> = {}): WorkspaceRepository {
  return {
    list: vi.fn(async () => ({ items: [item], hasMore: false })),
    remove: vi.fn(async () => true),
    ...overrides,
  };
}

describe("workspace service", () => {
  it("maps items to the wire shape and emits a cursor only when more pages exist", async () => {
    const repository = fakeRepository({
      list: vi.fn(async () => ({ items: [item], hasMore: true })),
    });
    const service = createWorkspaceService({ repository });

    const page = await service.list({ userId: "user-1" }, { limit: 1 });

    expect(page.items).toEqual([
      {
        kind: "lesson",
        type: "lesson",
        id: item.id,
        title: "Fractions",
        curriculum: "nigeria-nerdc",
        subject: "Mathematics",
        classLevel: "SS 2",
        createdAt: "2026-12-02T00:00:00.000Z",
        updatedAt: "2026-12-02T00:00:00.000Z",
      },
    ]);
    expect(page.nextCursor).toEqual(expect.any(String));
  });

  it("round-trips the opaque cursor back into a (createdAt, id) key", async () => {
    const repository = fakeRepository({
      list: vi.fn(async () => ({ items: [item], hasMore: true })),
    });
    const service = createWorkspaceService({ repository });

    const first = await service.list({ userId: "user-1" }, { limit: 1 });
    await service.list({ userId: "user-1" }, { limit: 1, cursor: first.nextCursor ?? "" });

    expect(repository.list).toHaveBeenLastCalledWith(
      expect.objectContaining({
        cursor: { createdAt: new Date("2026-12-02T00:00:00.000Z"), id: item.id },
      }),
    );
  });

  it("rejects a tampered cursor", async () => {
    const service = createWorkspaceService({ repository: fakeRepository() });

    await expect(
      service.list({ userId: "user-1" }, { limit: 20, cursor: "not-a-cursor" }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" } satisfies Partial<AppError>);
  });

  it("throws NOT_FOUND when no owned row was deleted", async () => {
    const service = createWorkspaceService({
      repository: fakeRepository({ remove: vi.fn(async () => false) }),
    });

    await expect(service.remove({ userId: "user-1" }, "lesson", item.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    } satisfies Partial<AppError>);
  });

  it("scopes the delete to the signed-in user", async () => {
    const repository = fakeRepository();
    const service = createWorkspaceService({ repository });

    await service.remove({ userId: "user-1" }, "lesson", item.id);

    expect(repository.remove).toHaveBeenCalledWith("user-1", "lesson", item.id);
  });
});
