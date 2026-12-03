import { Router } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { authenticate } from "./authenticate.js";
import { authorize } from "./authorize.js";

const asUser = authenticate({ verify: async () => ({ id: "user-1", claims: {} }) });
const adminOnly = (roles: readonly string[] | undefined) =>
  authorize("admin", { getRoles: async () => roles });

function buildApp() {
  const router = Router();
  router.get("/admin", asUser, adminOnly(["admin"]), (_req, res) => {
    res.json({ data: { ok: true } });
  });
  router.get("/member", asUser, adminOnly(["user"]), (_req, res) => {
    res.json({ data: { ok: true } });
  });
  router.get("/no-roles", asUser, adminOnly(undefined), (_req, res) => {
    res.json({ data: { ok: true } });
  });
  router.get("/anonymous", adminOnly(["admin"]), (_req, res) => {
    res.json({ data: { ok: true } });
  });

  return createApp({ apiRouter: router });
}

const withToken = (agent: request.Test) => agent.set("Authorization", "Bearer test-token");

describe("authorize", () => {
  it("allows a user with the required role", async () => {
    const res = await withToken(request(buildApp()).get("/api/v1/admin"));

    expect(res.status).toBe(200);
    expect(res.body.data.ok).toBe(true);
  });

  it("returns 403 when the user lacks the role", async () => {
    const res = await withToken(request(buildApp()).get("/api/v1/member"));

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });

  it("returns 403 when no roles are found", async () => {
    const res = await withToken(request(buildApp()).get("/api/v1/no-roles"));

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });

  it("returns 401 when no user is authenticated", async () => {
    const res = await request(buildApp()).get("/api/v1/anonymous");

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });
});
