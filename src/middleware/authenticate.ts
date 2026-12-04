import type { RequestHandler } from "express";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { getEnv } from "../config/env.js";
import { AppError } from "../core/errors.js";

export interface AuthUser {
  id: string;
  email?: string;
  claims: JWTPayload;
}

export type TokenVerifier = (token: string) => Promise<AuthUser>;

export interface AuthenticateOptions {
  /** When true, a missing token passes through as an anonymous request. */
  optional?: boolean;
  /** Injected in tests; defaults to Supabase JWKS verification. */
  verify?: TokenVerifier;
  jwksUrl?: string;
  issuer?: string;
  audience?: string;
}

/**
 * Verifies the Supabase access token (JWKS via `jose`) and sets `req.user`
 * (README §4.3). The user id comes from the token only — never from the body,
 * query string or headers.
 */
export function authenticate(options: AuthenticateOptions = {}): RequestHandler {
  let verifier = options.verify;

  return (req, _res, next) => {
    const header = req.get("authorization");
    const token = header === undefined ? undefined : parseBearer(header);

    if (token === undefined) {
      // Missing credentials are allowed on optional routes only.
      if (options.optional === true && header === undefined) {
        next();
        return;
      }

      next(new AppError("UNAUTHENTICATED"));
      return;
    }

    verifier ??= createJwksVerifier(options);

    verifier(token).then(
      (user) => {
        req.user = user;

        if (req.log !== undefined) {
          req.log = req.log.child({ userId: user.id });
        }

        next();
      },
      (error: unknown) => {
        next(new AppError("UNAUTHENTICATED", { cause: error }));
      },
    );
  };
}

function parseBearer(header: string): string | undefined {
  const [scheme, ...rest] = header.trim().split(/\s+/);

  if (scheme?.toLowerCase() !== "bearer") {
    return undefined;
  }

  const token = rest.join("");
  return token.length > 0 ? token : undefined;
}

function createJwksVerifier(options: AuthenticateOptions): TokenVerifier {
  const env = getEnv();
  const jwksUrl = options.jwksUrl ?? env.SUPABASE_JWKS_URL;
  const issuer = options.issuer ?? `${env.SUPABASE_URL.replace(/\/+$/, "")}/auth/v1`;
  const jwks = createRemoteJWKSet(new URL(jwksUrl));

  return async (token) => {
    const { payload } = await jwtVerify(token, jwks, {
      issuer,
      ...(options.audience === undefined ? {} : { audience: options.audience }),
    });

    if (typeof payload.sub !== "string" || payload.sub.length === 0) {
      throw new Error("access token is missing a subject");
    }

    return {
      id: payload.sub,
      ...(typeof payload.email === "string" ? { email: payload.email } : {}),
      claims: payload,
    };
  };
}
