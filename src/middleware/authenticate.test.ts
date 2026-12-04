import { Router } from "express";
import { generateKeyPair, jwtVerify, SignJWT } from "jose";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { authenticate, type TokenVerifier } from "./authenticate.js";

const keys = await generateKeyPair("RS256");
const otherKeys = await generateKeyPair("RS256");

let verify: TokenVerifier;

beforeAll(() => {
  verify = async (token) => {
    const { payload } = await jwtVerify(token, keys.publicKey);

    if (typeof payload.sub !== "string") {
      throw new Error("token has no subject");
    }

    return { id: payload.sub, claims: payload };
  };
});

function sign(key = keys.privateKey, sub = "user-1"): Promise<string> {
  return new SignJWT({ email: "teacher@example.com" })
    .setProtectedHeader({ alg: "RS256" })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(key);
}

function buildApp() {
  const router = Router();
  router.get("/protected", authenticate({ verify }), (req, res) => {
    res.json({ data: { userId: req.user?.id ?? null } });
  });
  router.get("/optional", authenticate({ optional: true, verify }), (req, res) => {
    res.json({ data: { userId: req.user?.id ?? null } });
  });

  return createApp({ apiRouter: router });
}

describe("authenticate", () => {
  it("sets req.user from a valid token", async () => {
    const res = await request(buildApp())
      .get("/api/v1/protected")
      .set("Authorization", `Bearer ${await sign()}`);

    expect(res.status).toBe(200);
    expect(res.body.data.userId).toBe("user-1");
  });

  it("returns a 401 envelope when the token is missing", async () => {
    const res = await request(buildApp()).get("/api/v1/protected");

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(typeof res.body.error.requestId).toBe("string");
  });

  it("returns a 401 envelope for an invalid token", async () => {
    const res = await request(buildApp())
      .get("/api/v1/protected")
      .set("Authorization", "Bearer not-a-real-jwt");

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("returns a 401 envelope for a token signed by another key", async () => {
    const res = await request(buildApp())
      .get("/api/v1/protected")
      .set("Authorization", `Bearer ${await sign(otherKeys.privateKey)}`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("returns a 401 envelope for a non-bearer scheme", async () => {
    const res = await request(buildApp())
      .get("/api/v1/protected")
      .set("Authorization", "Basic dXNlcjpwYXNz");

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("passes through anonymous requests when optional", async () => {
    const res = await request(buildApp()).get("/api/v1/optional");

    expect(res.status).toBe(200);
    expect(res.body.data.userId).toBeNull();
  });

  it("still rejects a present-but-invalid token when optional", async () => {
    const res = await request(buildApp())
      .get("/api/v1/optional")
      .set("Authorization", "Bearer broken");

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });
});
